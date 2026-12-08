"""Compare token usage, cost, speed and output quality across three Claude settings.

Settings tested:
  - Claude Opus 5.5 at effort "high"
  - Claude Fable 5.2 at effort "medium"
  - Claude Fable 5.2 at effort "low"

Each prompt is a storytelling task like the Suea Saming (เสือสมิง) project.
A blind judge scores every answer, and the script writes report.md with
per-setting averages.

Setup:  pip install anthropic
Auth:   ant auth login   # or set ANTHROPIC_API_KEY
Run:    python compare_models.py            (full run, about $2-4)
        python compare_models.py --quick    (2 prompts, about $1)
"""

import argparse
import json
import random
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import anthropic

# Per 1M tokens, Anthropic first-party API rates.
PRICES = {
    "claude-opus-5-5": {"in": 4.00, "out": 20.00, "cache_read": 0.20, "cache_write": 5.00},
    "claude-fable-5-2": {"in": 8.00, "out": 40.00, "cache_read": 0.20, "cache_write": 10.00},
}

CONFIGS = [
    {"name": "Opus 5.5 / high", "model": "claude-opus-5-5", "effort": "high"},
    {"name": "Fable 5.2 / medium", "model": "claude-fable-5-2", "effort": "medium"},
    {"name": "Fable 5.2 / low", "model": "claude-fable-5-2", "effort": "low"},
]

JUDGE = {"model": "claude-opus-5-5", "effort": "high"}

MAX_TOKENS = 16000  # hard cap per answer (thinking + text) to bound cost

PROMPTS = [
    {
        "id": "p1_research_list",
        "prompt": (
            "I'm doing a storytelling project on เสือสมิง (Suea Saming), the Thai weretiger. "
            "List the 10 most interesting Suea Saming legends or story types. For each: a title, "
            "where/when it is set, a 3-4 sentence plot summary, and why it works for storytelling. "
            "Flag anything you are unsure is authentic folklore."
        ),
    },
    {
        "id": "p2_thai_retelling",
        "prompt": (
            "เขียนเรื่องเล่าสั้นประมาณ 500 คำ เป็นภาษาไทย เรื่อง 'เสือสมิงกับไม้ขีดไฟ' "
            "นายพรานนั่งห้างกลางป่า มีคนแปลกหน้ามาเรียกให้ลงจากห้าง นายพรานโยนไม้ขีดไฟให้จุดไฟ "
            "แต่คนแปลกหน้าจุดไม่ติด ให้สร้างบรรยากาศน่ากลัวค่อยๆ เพิ่มขึ้น และจบแบบหักมุม "
            "เหมาะสำหรับเล่าปากเปล่าให้ผู้ฟังวัยรุ่น"
        ),
    },
    {
        "id": "p3_performance_script",
        "prompt": (
            "Write a 5-minute live storytelling script (spoken English) based on the Thai legend of a "
            "Suea Saming that disguises itself as a hunter's wife to lure him down from his tree platform "
            "at night. Include stage cues ([pause], [lower voice], sound effects) and two moments of "
            "audience interaction."
        ),
    },
    {
        "id": "p4_kids_adaptation",
        "prompt": (
            "Adapt the Karen belief that the Suea Saming is a guardian of the forest who punishes greedy "
            "hunters into a gentle 300-word picture-book story for children aged 6-8. It should be "
            "spooky-but-safe and end with a clear message about respecting nature."
        ),
    },
    {
        "id": "p5_cultural_analysis",
        "prompt": (
            "In about 400 words, explain what the Suea Saming legend reveals about Thai attitudes to the "
            "forest, hunting, magic (ไสยศาสตร์) and karma, and compare it briefly with one weretiger "
            "tradition from elsewhere in Southeast Asia. Write for a general audience at a storytelling "
            "festival."
        ),
    },
]

JUDGE_RUBRIC = """You are a strict, impartial judge of creative and informational writing.
Below is a task and {n} anonymous answers labelled {labels}. Score each answer from 1 to 10 on:
- accuracy: faithful to the task and to real Thai folklore; no invented "facts" presented as fact
- craft: storytelling quality, voice, structure, language quality (Thai or English as asked)
- instruction_following: length, format, audience and every requirement in the task
Then give an overall score from 1 to 10 (not an average - your holistic judgement).
Length is not a virtue by itself. Judge only what is on the page.

# Task
{task}

{answers}"""


def cost_of(model, usage):
    p = PRICES[model]
    return (
        (usage.input_tokens or 0) * p["in"]
        + (usage.output_tokens or 0) * p["out"]
        + (getattr(usage, "cache_read_input_tokens", 0) or 0) * p["cache_read"]
        + (getattr(usage, "cache_creation_input_tokens", 0) or 0) * p["cache_write"]
    ) / 1_000_000


def run_one(client, cfg, item):
    start = time.monotonic()
    try:
        with client.messages.stream(
            model=cfg["model"],
            max_tokens=MAX_TOKENS,
            output_config={"effort": cfg["effort"]},
            messages=[{"role": "user", "content": item["prompt"]}],
        ) as stream:
            first_token_at = None
            for _ in stream.text_stream:
                if first_token_at is None:
                    first_token_at = time.monotonic()
            msg = stream.get_final_message()
    except anthropic.APIStatusError as e:
        return {"config": cfg["name"], "prompt_id": item["id"], "error": f"{e.status_code}: {e.message}"}
    except anthropic.APIConnectionError as e:
        return {"config": cfg["name"], "prompt_id": item["id"], "error": f"connection: {e}"}

    elapsed = time.monotonic() - start
    text = "".join(b.text for b in msg.content if b.type == "text")
    u = msg.usage
    return {
        "config": cfg["name"],
        "model": cfg["model"],
        "effort": cfg["effort"],
        "prompt_id": item["id"],
        "stop_reason": msg.stop_reason,
        "input_tokens": u.input_tokens,
        "output_tokens": u.output_tokens,  # includes hidden thinking
        "cache_read_input_tokens": getattr(u, "cache_read_input_tokens", 0) or 0,
        "visible_chars": len(text),
        "seconds_total": round(elapsed, 1),
        "seconds_to_first_text": round(first_token_at - start, 1) if first_token_at else None,
        "cost_usd": round(cost_of(cfg["model"], u), 4),
        "text": text,
    }


JUDGE_SCHEMA = {
    "type": "object",
    "properties": {
        "scores": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "label": {"type": "string"},
                    "accuracy": {"type": "integer"},
                    "craft": {"type": "integer"},
                    "instruction_following": {"type": "integer"},
                    "overall": {"type": "integer"},
                    "comment": {"type": "string"},
                },
                "required": ["label", "accuracy", "craft", "instruction_following", "overall", "comment"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["scores"],
    "additionalProperties": False,
}


def judge(client, item, results, rng):
    ok = [r for r in results if "error" not in r and r["stop_reason"] != "refusal" and r["text"]]
    if not ok:
        return [], 0.0
    rng.shuffle(ok)
    labels = [chr(ord("A") + i) for i in range(len(ok))]
    answers = "\n\n".join(f"# Answer {lab}\n{r['text']}" for lab, r in zip(labels, ok))
    prompt = JUDGE_RUBRIC.format(n=len(ok), labels=", ".join(labels), task=item["prompt"], answers=answers)
    with client.messages.stream(
        model=JUDGE["model"],
        max_tokens=MAX_TOKENS,
        output_config={"effort": JUDGE["effort"], "format": {"type": "json_schema", "schema": JUDGE_SCHEMA}},
        messages=[{"role": "user", "content": prompt}],
    ) as stream:
        msg = stream.get_final_message()
    judge_cost = cost_of(JUDGE["model"], msg.usage)
    if msg.stop_reason == "refusal":
        return [], judge_cost
    data = json.loads("".join(b.text for b in msg.content if b.type == "text"))
    by_label = {s["label"].strip().upper(): s for s in data["scores"]}
    out = []
    for lab, r in zip(labels, ok):
        s = by_label.get(lab)
        if s:
            out.append({"config": r["config"], "prompt_id": item["id"], **{k: s[k] for k in s if k != "label"}})
    return out, judge_cost


def fmt(x, nd=0):
    return "-" if x is None else f"{x:,.{nd}f}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true", help="only the first 2 prompts")
    ap.add_argument("--out", default="results", help="output directory")
    args = ap.parse_args()

    prompts = PROMPTS[:2] if args.quick else PROMPTS
    out_dir = Path(args.out)
    (out_dir / "answers").mkdir(parents=True, exist_ok=True)
    client = anthropic.Anthropic()
    rng = random.Random(42)

    jobs = [(cfg, item) for item in prompts for cfg in CONFIGS]
    print(f"Running {len(jobs)} requests...", file=sys.stderr)
    with ThreadPoolExecutor(max_workers=3) as pool:
        runs = list(pool.map(lambda j: run_one(client, *j), jobs))

    for r in runs:
        tag = f"{r['prompt_id']}__{r['config'].replace(' ', '').replace('/', '_')}"
        status = r.get("error") or r["stop_reason"]
        print(f"  {r['config']:<20} {r['prompt_id']:<24} {status}", file=sys.stderr)
        if "text" in r:
            (out_dir / "answers" / f"{tag}.md").write_text(r["text"], encoding="utf-8")

    print("Judging...", file=sys.stderr)
    scores, judge_cost = [], 0.0
    for item in prompts:
        s, c = judge(client, item, [r for r in runs if r["prompt_id"] == item["id"]], rng)
        scores += s
        judge_cost += c

    (out_dir / "results.json").write_text(
        json.dumps({"runs": [{k: v for k, v in r.items() if k != "text"} for r in runs],
                    "scores": scores, "judge_cost_usd": round(judge_cost, 4)},
                   ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    rows = []
    for cfg in CONFIGS:
        rs = [r for r in runs if r["config"] == cfg["name"] and "error" not in r]
        ss = [s for s in scores if s["config"] == cfg["name"]]
        avg = lambda xs: statistics.mean(xs) if xs else None
        total_cost = sum(r["cost_usd"] for r in rs)
        mean_score = avg([s["overall"] for s in ss])
        rows.append({
            "name": cfg["name"],
            "n": len(rs),
            "errors": sum(1 for r in runs if r["config"] == cfg["name"] and "error" in r),
            "truncated": sum(1 for r in rs if r["stop_reason"] == "max_tokens"),
            "refusals": sum(1 for r in rs if r["stop_reason"] == "refusal"),
            "in": avg([r["input_tokens"] for r in rs]),
            "out": avg([r["output_tokens"] for r in rs]),
            "chars": avg([r["visible_chars"] for r in rs]),
            "secs": avg([r["seconds_total"] for r in rs]),
            "cost": avg([r["cost_usd"] for r in rs]),
            "total_cost": total_cost,
            "score": mean_score,
            "acc": avg([s["accuracy"] for s in ss]),
            "craft": avg([s["craft"] for s in ss]),
            "instr": avg([s["instruction_following"] for s in ss]),
            "pts_per_dollar": (mean_score / avg([r["cost_usd"] for r in rs])) if rs and mean_score else None,
        })

    lines = [
        "# Claude settings comparison",
        "",
        f"Prompts: {len(prompts)} storytelling tasks · cap {MAX_TOKENS:,} output tokens per answer · "
        f"judge: {JUDGE['model']} at {JUDGE['effort']}, blind and shuffled",
        "",
        "| Setting | Avg output tokens (incl. thinking) | Avg visible chars | Avg seconds | Avg $ / answer | "
        "Overall score /10 | Accuracy | Craft | Instructions | Score per $ |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f"| {r['name']} | {fmt(r['out'])} | {fmt(r['chars'])} | {fmt(r['secs'], 1)} | "
            f"${fmt(r['cost'], 4)} | {fmt(r['score'], 2)} | {fmt(r['acc'], 1)} | {fmt(r['craft'], 1)} | "
            f"{fmt(r['instr'], 1)} | {fmt(r['pts_per_dollar'], 0)} |"
        )
    lines += ["", "| Setting | Answers | Errors | Hit token cap | Refusals | Total $ |", "|---|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['name']} | {r['n']} | {r['errors']} | {r['truncated']} | {r['refusals']} | ${r['total_cost']:.3f} |")
    lines += ["", "## Per-prompt overall scores", "", "| Prompt | " + " | ".join(c["name"] for c in CONFIGS) + " |",
              "|---|" + "---|" * len(CONFIGS)]
    for item in prompts:
        cells = []
        for cfg in CONFIGS:
            s = next((s for s in scores if s["config"] == cfg["name"] and s["prompt_id"] == item["id"]), None)
            cells.append(str(s["overall"]) if s else "-")
        lines.append(f"| {item['id']} | " + " | ".join(cells) + " |")
    lines += ["", "## Judge comments", ""]
    for s in scores:
        lines.append(f"- **{s['prompt_id']} · {s['config']}** ({s['overall']}/10): {s['comment']}")
    test_cost = sum(r["total_cost"] for r in rows)
    lines += ["", f"Run cost: answers ${test_cost:.3f} + judge ${judge_cost:.3f} = **${test_cost + judge_cost:.3f}**"]

    report = "\n".join(lines)
    (out_dir / "report.md").write_text(report, encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
