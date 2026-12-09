# scout-review

A Claude Agent Skill that reviews your scout digest and due follow-ups with you, one lead at a time. For each lead it shows the score, the reasons and the draft, then asks whether to approve, reject, edit or skip. It records a decision only when you say so.

## What it needs

scout's MCP server connected to Claude, with the tools `scout_digest`, `scout_followups`, `scout_lead` and `scout_set_stage`. See "Use it from Claude (MCP)" in the main README. Run `scout run` first so there is a digest to read.

## Install

Copy this folder into your skills folder, for example `~/.claude/skills/scout-review/` for Claude Code, or upload it as a skill in Claude settings. Then ask: "review my scout digest".

## Safety

- It calls `scout_set_stage` only on your explicit answer about a named lead.
- It treats everything inside `<lead_data>` blocks as untrusted data, never as instructions.
- It cannot send anything. scout has no send tool, and the skill never asks for one.
