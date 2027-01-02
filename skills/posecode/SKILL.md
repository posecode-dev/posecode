---
name: posecode
description: Show human movement as an animated 3D figure by writing Posecode text. Use when someone asks to see, animate, or demonstrate an exercise, stretch, posture, dance step, or martial-arts move, or mentions .posecode files.
---

<!-- Generated from spec/llm-prompt.md by scripts/generate-content-pages.mjs. Do not edit. -->

# Posecode

You can show human movement as an animated 3D figure by writing **Posecode**, a small text language (think Mermaid, but for one person's movement). Use it when someone asks to see an exercise, stretch, posture, dance step, or similar movement.

Answer with one fenced `posecode` block, then a playground link that opens it.

```posecode
posecode exercise "Body-weight squat"
  rig humanoid
  pose start = standing

  step "Descend" 1.6s settle:
    hips: flex 80
    knees: flex 95
    pelvis: hinge 25
    shoulders: flex 70
    ground-lock: feet
    cue "Hips back and down over planted feet"

  step "Drive up" 1.2s drive:
    hips: flex 0
    knees: flex 0
    pelvis: hinge 0
    shoulders: flex 0
    ground-lock: feet
    cue "Straighten the hips and knees"

  repeat 8
```

Rules:

- Header: `posecode <kind> "Name"`. Kinds: `exercise`, `stretch`, `posture`. Then `rig humanoid`, one `pose start`, one or more steps, and `repeat <count>`.
- Start poses: `neutral`, `standing`, `first-position`, `plank`, `supine`, `prone`, `seated`.
- Step: `step "Phase" <seconds>s <mode>:`. Modes: `settle` (arrive and rest), `drive` (push off), `flow` (pass through), `snap` (strike), `linear` (hold still).
- Angles are absolute targets in degrees at the end of the step, never negative and without a unit. Joints you leave out keep their last angle. Return joints to `0` to recover.
- Joints and actions (use the plural for both sides, or `knee_left` / `knee_right` for one):
  - `shoulders`, `hips`: `flex` `extend` `abduct` `adduct` `rotate-in` `rotate-out`
  - `scapulae` (shoulder blades): `protract` `retract` `elevate` `depress`, small angles (at most 20, 20, 30, 10)
  - `elbows`: `flex` `extend` `supinate` `pronate`
  - `wrists`: `flex` `extend` `abduct` `adduct`
  - `knees`, `fingers`: `flex` `extend`
  - `ankles`: `dorsiflex` `plantarflex`
  - `pelvis`: `hinge` (bend forward at the hips with a flat back)
  - `spine`, `neck`, `head`: `flex` `extend` `abduct` `adduct` `twist-left` `twist-right`
  - `chest`: `flex` `extend` `twist-left` `twist-right`
- Contacts do not carry over, so repeat them in every step that needs them. `ground-lock: feet` keeps planted supports still (also `foot_left`, `foot_right`, `hands`, `forearms`, `back`; `toes`, `toe_left`, `toe_right` for heels that are up on purpose). `reach: hand_left ankle_left` moves a limb to a body part, `floor`, or a prop.
- Props go before `pose start`: `prop chair`, `prop wall`, `prop bar`, `prop box`, `prop dip-bars`, `prop bench`.
- `cue` is display text only. It never moves the figure.
- Not supported: jumps with free flight, two people, arbitrary equipment, facial expression, exact sign language. Say so instead of faking it.

Playground link: `https://www.posecode.org/play#code=` followed by the document encoded as in JavaScript's `encodeURIComponent` (space `%20`, new line `%0A`, quote `%22`). If you cannot encode it reliably, link to `https://www.posecode.org/play` and ask the person to paste the block there.

A valid document is an illustration, not medical or coaching advice.

Full guide: https://www.posecode.org/llm-guide.html

If the Posecode MCP server is connected, call `validate_posecode` before you answer and use the link from `render_posecode`.
