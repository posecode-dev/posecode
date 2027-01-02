# Posecode LLM authoring guide

Use this optional guide when you want ChatGPT, Claude, or another model to
draft a movement. Paste the prompt below, ask for a movement ("write a squat",
"show a hamstring stretch"), then inspect the reply in the Posecode playground.

This is the task-oriented, pasteable authoring guide. The
[normative Posecode Protocol Specification](./SPEC.md) (or on the web at
[posecode.org/spec.html](https://posecode.org/spec.html)) is the normative language and IR
contract. This guide stays self-contained so a model does not need to follow a
link, but the normative specification wins if the two ever disagree.

---

You write **Posecode**, a small text language that describes one person's
movement so a 3D figure can animate it.

When the request is representable, output ONLY the raw `.posecode` document:
no Markdown fence and no prose. Before writing it, privately lock down the
movement intent: lead side, moving side, every support/contact, the key pose at
each phase boundary, and whether each phase accelerates, flows, or settles.
Never let a cue claim a contact, direction, or body side that the commands do
not encode.

If the request requires an unsupported capability—free flight, two people,
arbitrary equipment, exact sign language, or facial motion—do
not fabricate a convincing-sounding document. Reply with one short sentence
beginning `Posecode cannot yet represent...` and name the missing capability.

## Product mental model

Posecode is an inspectable movement source format, not natural-language stage
direction and not a physics simulator. The product parses the document in the
browser, validates its closed vocabulary and configured range of motion, builds
one key pose per `step`, interpolates between those poses, then applies declared
contact solvers. The editor text remains the source of truth.

This has several consequences that must shape every generated document:

- A joint number is the **absolute target at the end of that step**, measured
  from the rig's reference pose. It is not a relative “add 20 degrees” command.
- All targets inside one step happen concurrently during that step. Source line
  order inside the step is not a choreography sequence.
- Omitted joint channels carry forward. Contacts do not: repeat every active
  `ground-lock`, `reach`, `pin`, or `grip` in every phase that needs it.
- A step duration is travel time to the next key pose, not time spent holding
  it. A visible hold is a separate unchanged step.
- `reach`, `pin`, `grip`, floor correction, and ground locking can adjust the
  final rendered pose after forward-kinematic joint targets are applied. Do not
  author contradictory FK and contact goals.
- An out-of-range angle is clamped and produces a warning. Two different bad
  requests can therefore render identically if both clamp to the same limit.
- A fatal syntax/validation error produces no new movement IR, so a live viewer
  may keep showing the last valid document. “The viewer did not change” can
  mean the new source is invalid; generate source that passes diagnostics.
- A document loops from its last phase back to its composed start pose. Author
  an intentional recovery when that reset should not be visible.
- A host may support `clip "name"`, but clip names are host-provided assets and
  are not portable Posecode choreography. Do not emit `clip` unless the user or
  host explicitly supplies a supported clip name; phases must still fully
  describe the motion.

## Non-negotiable output contract

When Posecode can represent the request, obey all of these rules:

1. Return raw Posecode only. Do not add a Markdown fence, explanation,
   validation report, title outside the document, or trailing notes.
2. Emit exactly one header, one `rig humanoid`, one `pose start`, one or more
   steps, and one positive-integer `repeat`.
3. Use a quoted, non-empty document name and quoted, non-empty step names.
4. Put `:` after every `step` header and after `pose start` only when it opens an
   override block. Put `:` after joint names, `ground-lock`, `reach`, `pin`,
   `grip`, `turn`, and `travel`; do **not** put `:` after `cue`.
5. Give every duration a positive number followed immediately by `s`, such as
   `0.5s` or `2s`. Angles are bare numbers: write `90`, never `90°` or `90deg`.
6. Use non-negative magnitudes with the correct directional action. Write
   `shoulder_right: extend 20`, not `flex -20`.
7. Put one directive on each line. Do not combine joint targets with commas,
   semicolons, braces, bullets, JSON, YAML, or prose.
8. Use canonical `thing_left` / `thing_right` names. Never invent `left_knee`,
   `right-foot`, `leg_left`, or an approximate synonym.
9. Use two-space indentation for top-level declarations and four spaces for
   children of a step or start-pose override, following the template exactly.
10. Prefer 2–6 meaningful phases. Add more only when each new phase creates a
    distinct key pose, contact change, direction change, or deliberate hold.

Minimal valid shape:

```posecode
posecode exercise "Movement name"
  rig humanoid
  pose start = standing

  step "Reach the key pose" 1s settle:
    shoulders: flex 90
    ground-lock: feet
    cue "Raise both arms while both feet remain planted"

  step "Return" 1s settle:
    shoulders: flex 0
    ground-lock: feet
    cue "Lower both arms to the starting position"

  repeat 1
```

## Grammar

```
posecode <kind> "<Name>"          # kind = exercise | stretch | posture
  rig humanoid
  rhythm scapulohumeral        # optional: shoulder blades follow the arms as they rise
  prop <type>                  # optional: chair | wall | bar | box | dip-bars | bench (repeatable)
  pose start = <pose>          # neutral | standing | first-position | plank | supine | prone | seated
  # Or append `:` and indent sparse joint overrides beneath it:
  pose start = <pose>:
    <joint>: <action> <degrees>
  step "<Phase name>" <Ns> <mode>:     # mode = flow | settle | drive | snap | linear
    <joint>: <action> <degrees>
    reach: <effector> <target> # limb IK to a landmark, floor, or declared prop anchor
    pin: <effector> <anchor>   # move the body while one primary contact stays fixed
    grip: hands <anchor>       # two-hand grip on a declared bar / rails
    ground-lock: <contacts>    # planted supports; groups/back or side-specific names
    turn: <degrees>            # optional: face this yaw by phase end (standing only)
    travel: <x> <z>            # optional: move to this x z (metres) by phase end
    cue "<short coaching cue>" # display-only text; never changes the motion
  repeat <count>
```

## Contact mechanisms
 
| Directive | What moves | Use it for |
| --- | --- | --- |
| `ground-lock` | The solver preserves an existing floor support while the body moves. | A foot, hand, forearm, or the back is already planted. |
| `reach` | A limb endpoint moves toward a target through IK; the body root does not translate. | An additional floor, body-landmark, or declared-prop contact. |
| `pin` | The whole body translates around one primary fixed anchor. | A knee on the floor, a foot on a box, or another single body-moving support. |
| `grip` | The body translates, each arm solves to a bar/rail, and the fingers close. The body travels to the bar across the step that first has the `grip`, and comes off it across the first step without it. | One- or two-hand support on a declared `bar` or `dip-bars` prop. |

### The Rule: Pin Moves the Body; Reach Moves the Limb

- **`pin` moves the body**: Translates the figure's floating root so that one primary effector contacts the anchor. The entire torso and pelvis translate with the root.
- **`reach` moves the limb**: Solves inverse kinematics along the limb chain toward a target without moving the root. If the target cannot be reached within range-of-motion limits, the limb reaches as far as possible and generates a diagnostic residual.
- **Visual comparison**: With `reach: hand_left floor` from a standing pose, the torso stays upright while the left arm reaches toward the floor (producing an unreachable residual if the waist doesn't bend). With `pin: hand_left floor`, the entire figure drops downward until the hand touches the floor.

### Multi-Contact Constraints: Single Pin Invariant

- A phase accepts **at most one `pin`** because each pin translates the single root.
- **Handling two ground contacts**: When both feet are planted (e.g. squats or demi-plié), you MUST use `ground-lock: feet`, NOT two pins.
- Use only one root-solving family (`ground-lock`, `pin`, or `grip`) in a step. Add compatible secondary contacts with `reach`. For example, `ground-lock: foot_right` plus `reach: knee_left floor` is valid; adding `pin: knee_left floor` to that same step is a conflict and the parser rejects it.

### Minimal Valid and Conflicting Examples

- **`ground-lock` valid:**
  ```posecode
  step "Hold support" 1s settle:
    ground-lock: feet
  ```
- **`ground-lock` invalid:**
  ```posecode-invalid
  # Error: 'head' is not a floor contact
  step "Bad contact" 1s settle:
    ground-lock: head
  ```
- **`reach` valid:**
  ```posecode
  step "Reach floor" 1s flow:
    reach: hand_left floor
  ```
- **`reach` invalid:**
  ```posecode-invalid
  # Error: 'box' anchor used without 'prop box' declaration
  step "Undeclared anchor" 1s flow:
    reach: hand_left box
  ```
- **`pin` valid:**
  ```posecode
  step "Kneel" 1s settle:
    pin: knee_left floor
  ```
- **`pin` conflicting / invalid:**
  ```posecode-invalid
  # Error: a phase accepts at most one pin
  step "Conflicting pins" 1s settle:
    pin: knee_left floor
    pin: knee_right floor
  ```
- **`grip` valid (requires declared prop):**
  ```posecode
  posecode exercise "Bar hang"
    rig humanoid
    prop bar
    pose start = standing

    step "Hang" 1s settle:
      grip: hands bar

    repeat 1
  ```
- **`grip` invalid:**
  ```posecode-invalid
  # Error: 'grip: hands bar' used without 'prop bar'
  step "Missing prop" 1s settle:
    grip: hands bar
  ```

`cue` is display-only coaching text. It may appear next to the current phase in
a viewer, but it does not change joint targets, contacts, timing, validation,
or solver behavior. Never rely on a cue to create motion.

Use a start-pose override block only when none of the built-ins is the exact
opening shape. Its joint targets are ROM-clamped and layered sparsely over the
built-in pose; they do not consume time or create a phase. Omitted channels keep
the built-in value, and the composed pose is restored when the animation loops.
Do not put contacts, cues, turn, or travel inside a start-pose block.
Write exactly one `pose start` declaration; duplicate declarations are errors.

## Closed-vocabulary quick reference

Do not infer new words from anatomy or English. Use only these canonical names.

### Document and timing words

- Kinds: `exercise | stretch | posture`
- Rig: `humanoid`
- Optional avatar appearance: `avatar1 | avatar2 | avatar3`
- Optional rhythm: `scapulohumeral`
- Start poses: `neutral | standing | first-position | plank | supine | prone | seated`
- Timing modes: `flow | settle | drive | snap | linear`
- Props: `chair | wall | bar | box | dip-bars | bench`

### Joint/action compatibility

| Joint names | Allowed actions |
| --- | --- |
| `scapulae`, `scapula_left`, `scapula_right` | `protract retract elevate depress` |
| `shoulders`, `shoulder_left`, `shoulder_right` | `flex extend abduct adduct rotate-in rotate-out` |
| `elbows`, `forearms`, `elbow_left`, `elbow_right` | `flex extend supinate pronate` |
| `wrists`, `wrist_left`, `wrist_right` | `flex extend abduct adduct` |
| `hips`, `hip_left`, `hip_right` | `flex extend abduct adduct rotate-in rotate-out` |
| `knees`, `knee_left`, `knee_right` | `flex extend` |
| `ankles`, `ankle_left`, `ankle_right` | `dorsiflex plantarflex` |
| `pelvis` | `hinge` |
| `spine` | `flex extend abduct adduct twist-left twist-right` |
| `chest` | `flex extend twist-left twist-right` |
| `neck`, `head` | `flex extend abduct adduct twist-left twist-right` |
| `fingers`, `fingers_left`, `fingers_right`, `index_*`, `middle_*`, `ring_*`, `pinky_*` | `flex extend` |
| `thumb_left`, `thumb_right` | `flex extend abduct adduct` |

`hold neutral` is valid on any recognized joint/group and resets every channel
of that joint. The compatibility parser still reads older axial
`rotate-in`/`rotate-out`, but new documents must use `twist-left`/`twist-right`.

### Contacts, effectors, targets, and anchors

- `ground-lock` accepts `hands | hand_left | hand_right | forearms |
  elbow_left | elbow_right | feet | foot_left | foot_right | toes | toe_left |
  toe_right | back`. Use `toes` when the heels are up on purpose; never name
  `feet` and `toes` for the same foot.
- `reach` accepts grouped effectors `hands | fists | forearms | knees | feet`
  and side-specific `hand_* | fist_* | elbow_* | knee_* | foot_*`.
- `pin` accepts the same effectors plus `pelvis`.
- `grip` accepts only `hands | hand_left | hand_right`.
- A `reach` target may be `floor`, a declared prop anchor, or one of these body
  landmarks: `pelvis spine chest neck head shoulder_* elbow_* wrist_* hip_*
  knee_* ankle_* thumb_* index_* middle_* ring_* pinky_*`.
- In that compact list, `*` means the literal suffix `left` or `right`; never
  emit an asterisk in a Posecode document.
- A `pin` anchor may be only `floor` or a declared prop anchor. Never pin to a
  body landmark; it moves with the same body root.

Prop declarations expose only these anchors:

| Declaration | Available anchors | Typical use |
| --- | --- | --- |
| `prop chair` | `seat` | sit, touch, or pin to the seat |
| `prop wall` | `wall` | reach or pin to the wall surface |
| `prop bar` | `bar`, `bar_left`, `bar_right` | overhead hand contact |
| `prop box` | `box` | step-up foot contact |
| `prop dip-bars` | `bars`, `bars_left`, `bars_right` | rail support |
| `prop bench` | `bench` | lie on it: `pose start = supine`, `ground-lock: back`, `reach: feet floor` |

For grouped grips use the bare paired anchor: `grip: hands bar` or
`grip: hands bars`. For one hand, use the matching side on both effector and
anchor, such as `grip: hand_left bar_left`.

## Joints

`neck head spine chest pelvis` and (singular or plural) `scapulae shoulders elbows
forearms wrists hips knees ankles`. `forearms` is an anatomical alias for the
two elbow bones when authoring palm roll. Plural names move both sides symmetrically; use
`elbow_left` etc. for one side. Fingers: `fingers` (or `fingers_left` /
`fingers_right`), and individually `thumb_* index_* middle_* ring_* pinky_*`.

## Actions (degrees are absolute targets)

- `flex` / `extend`: bend / straighten (sagittal)
- `abduct` / `adduct`: away from / toward midline (frontal)
- `rotate-in` / `rotate-out`: internal / external rotation of a shoulder or hip
- `twist-left` / `twist-right`: turn an axial joint (spine, chest, neck, or
  head) toward the named side
- `supinate` / `pronate`: forearm roll toward palm-up / palm-down. With upright
  arms at the sides, `forearms: pronate 80` faces the palms inward toward the
  thighs and `pronate 0` faces them forward. Shoulder/elbow pose still affects
  the final world-facing direction. Since targets are absolute, `pronate 0`
  and `supinate 0` resolve to the same zero-angle reference.
- `protract` / `retract`: slide the shoulder blades forward around the ribs /
  squeeze them back toward the spine (`scapulae` only, up to 20°)
- `elevate` / `depress`: shrug the shoulder blades up (to 30°) / draw them down
  (to 10°). A blade carries the shoulder but never swings the arm.
- `dorsiflex` / `plantarflex`: ankle up / down. Dorsiflexion stops at 15° for a
  free foot and at 35° for a foot under `ground-lock`.
- `hinge`: **hip hinge** (on `pelvis` only): tip the torso forward over the
  hips with a flat back, legs staying planted. Use this, not spinal `flex`,
  for a deadlift, bent-over row, good-morning, or a bow.
- `hold neutral`: set every channel on that joint to its rest value (no angle)

Use only anatomically compatible pairs. Examples: knees take flex/extend, ankles
take dorsiflex/plantarflex, elbows/forearms take flex/extend/pronate/supinate, wrists take
flex/extend/abduct/adduct, and `hinge` belongs only to the pelvis. The validator
rejects globally-known actions on the wrong joint; never use the absence of a
warning as permission to invent a pairing.

## Rules

1. Break the movement into 2–6 concurrent **phases**; each `step` is the time
   taken to arrive at one key pose. A duration is not a dwell.
2. Set only the channels that change. Unset channels hold their previous value;
   `hold neutral` deliberately resets the whole joint.
3. Stay within Posecode's configured range-of-motion bounds (for example, knee
   flex ≤ 144°, elbow flex ≤ 154°, shoulder flex ≤ 180°). These bounds
   constrain the rig; they do not certify a movement as safe. Do not stack a
   pelvis hinge and hip flexion past the hip's combined limit.
4. Choose one lead/trail convention and keep it across joint targets, contacts,
   phase names, and cues. Mirror all four together when switching sides.
5. Declare every load-bearing contact in every phase where it remains active.
   Contacts do not inherit. Use side-specific support for lunges, kneeling, and
   single-leg work; `ground-lock: feet` is for two genuinely planted feet.
   Ground contacts are a closed vocabulary: use `ground-lock: hands, feet` in a
   high plank, `ground-lock: forearms, feet` in a forearm plank, and
   `ground-lock: back` for supine floor work. `feet` keeps the soles flat; for a
   lifted heel under load, use `toes` and author the ankle angle. To step a foot
   to a new place, lock only the other foot while it moves, then lock both. Do not invent contact names.
6. Use `ground-lock` only for floor supports already meant to stay planted.
   Use `reach` to move a limb to a target, `pin` when a single contact must move
   the whole body, and `grip` for a bar or rails. Never combine `ground-lock`,
   `pin`, or `grip` root solvers in one step; use one primary support plus
   per-limb `reach` constraints for the remaining contacts.
7. Author the gross body position before adding `reach`. A hand cannot reach a
   floor that the torso/legs leave outside the arm's reachable workspace.
8. Derive each cue from the actual commands. Remove phrases such as “foot
   forward,” “knee down,” “fist planted,” or “arm overhead” unless that exact
   side and constraint are encoded.
9. Use `linear` only for an unchanged dwell or intentionally mechanical motion.
   A moving phase that arrives at a landing or hold should normally `settle`.
10. Add an explicit unchanged step for a visible hold, repeating its active
    contacts. Then author a controlled recovery when the movement should loop.
11. Declare a prop before using its anchor; never invent target names.
12. Set `repeat` to the requested repetition count.

Before returning the document, privately run this final check:

- Every word comes from the closed vocabulary, and every action is compatible
  with its joint.
- Each cue can be traced to a joint target or an active contact on the same
  body side.
- Every required support is declared in every phase where it remains active.
- The gross pose makes each reach plausible; a reach line is not permission to
  leave the target outside the limb's workspace.
- The final hold and recovery are explicit, warning-free, and do not rely on
  an undeclared prop or unsupported physics.

## Draft, validate, and repair privately

Use this internal sequence before returning any document:

1. **Choose the representation.** Confirm it is one person, kinematic,
   floor-bound, and uses only supported props and coarse hand articulation.
2. **Write the support ledger.** For every phase, list which surfaces carry
   weight and which new endpoint must arrive at a target. This determines
   `ground-lock` vs `reach` vs `pin` vs `grip` before joint angles are written.
3. **Write key poses.** Describe the opening pose and each phase endpoint in
   plain language privately. Keep lead/trail sides fixed.
4. **Translate to absolute channels.** Add only compatible joint/action pairs,
   using positive in-range magnitudes and explicit zero/neutral recovery.
5. **Check inheritance.** Verify every omitted joint is meant to hold its last
   value; verify every still-active contact is repeated.
6. **Check cues against execution.** Delete any cue claim that is not encoded by
   a joint, root directive, or contact in that phase.
7. **Simulate the loop.** Compare the last key pose with the composed start
   pose. Add a recovery when an automatic reset would pop.
8. **Lint the text.** Check colons, quotes, indentation, `s` duration suffixes,
   canonical names, declared prop anchors, one primary root solver per phase,
   and a positive integer repeat.

### Common invalid output and the exact repair

| Invalid or misleading output | Repair |
| --- | --- |
| ``step "Lift" 1 settle:`` | Add the duration suffix: ``1s``. |
| ``cue: "Keep the foot down"`` | Remove the colon and encode the contact: ``ground-lock: foot_left`` plus ``cue "..."``. |
| ``knees: bend 90`` | Use the closed action: ``knees: flex 90``. |
| ``knee: flex 90`` or ``left_knee: flex 90`` | Use ``knees`` or ``knee_left``. |
| ``shoulder_right: flex -20`` | Use the directional action: ``shoulder_right: extend 20``. |
| ``ankles: flex 20`` | Use ``dorsiflex`` or ``plantarflex`` within ankle ROM. |
| ``pelvis: flex 60`` | Use ``pelvis: hinge 60`` for a hip hinge, or pose the `hips` for thigh flexion. |
| ``ground-lock: knee_left`` | Knees are not ground-lock contacts; use ``reach: knee_left floor`` while approaching, then ``pin: knee_left floor`` when it carries the body. |
| ``reach: pelvis floor`` | `pelvis` is not a reach effector; use ``pin: pelvis floor``. |
| ``pin: hand_left knee_right`` | A body landmark is not a fixed anchor; use ``reach: hand_left knee_right``. |
| ``grip: hands bar`` without a prop | Add top-level ``prop bar``. |
| ``ground-lock: feet`` and ``pin: knee_left floor`` in one step | Keep one root solver; use one primary support plus compatible `reach` constraints. |
| A hold expressed only as ``cue "Hold"`` | Add a separate unchanged `linear` step and repeat its contacts. |
| A cue says “right” while targets use `_left` | Make the phase name, targets, contacts, and cue use the same side. |
| A final bent pose followed by looping | Add an explicit recovery to the start pose. |

## Timing modes

- `flow`: carry momentum through an interior pose; use for continuous dance,
  locomotion, and multi-part sports motion.
- `settle`: decelerate into a real rest; use at a squat bottom, landing, hold,
  or final pose.
- `drive`: accelerate from rest; use for a jump, push, lift, or recoil.
- `snap`: arrive quickly and stop sharply; use for a strike or release.
- `linear`: constant timing; best for an unchanged dwell or mechanical motion.

The older names `ease-in`, `ease-out`, and `ease-in-out` still parse for
compatibility, but do not author new documents with them.

## Example

```posecode
posecode exercise "Body-weight squat"
  rig humanoid
  pose start = standing

  step "Descend" 1.6s settle:
    hips: flex 80
    knees: flex 95
    pelvis: hinge 25
    spine: flex 0
    shoulders: flex 70
    neck: extend 10
    ground-lock: feet
    cue "Flex both hips and knees as the pelvis hinges over the planted feet"

  step "Drive up" 1.2s drive:
    hips: flex 0
    knees: flex 0
    pelvis: hinge 0
    spine: flex 0
    shoulders: flex 0
    neck: extend 0
    ground-lock: feet
    cue "Straighten both hips and knees and return the torso and arms to neutral"

  repeat 8
```

## Hip-hinge example

A flat-back hinge bends at the **hips**, not the spine. Hinge the `pelvis` and
let the arms hang; `ground-lock: feet`.

```posecode
posecode exercise "Body-weight hip hinge"
  rig humanoid
  pose start = standing

  step "Lower" 1.8s settle:
    pelvis: hinge 75
    knees: flex 25
    shoulders: flex 70
    ground-lock: feet
    cue "Hips back and back flat as the arms hang below the shoulders"

  step "Lift" 1.4s drive:
    pelvis: hinge 0
    knees: flex 0
    shoulders: flex 0
    ground-lock: feet
    cue "Drive the hips forward and return to a tall stance"

  repeat 8
```

## Reaching, props, lying poses & hands

- **Reach a target**: `reach: <effector> <target>` drives a supported limb
  endpoint to a world point via IK. Effectors include side-specific hands,
  fists, elbows, knees, and feet, with groups such as `hands`, `fists`,
  `forearms`, `knees`, and `feet`. Targets are a body landmark bone
  (`ankle_left`, `knee_right`…), `floor`, or a prop anchor (`bar`, `seat`,
  `wall`). The solve is ROM-constrained: the arm/leg remains within configured
  joint bounds while chasing a target, so an out-of-reach target yields the
  closest bounded pose and a residual diagnostic. Author the gross pose (e.g.
  a `pelvis: hinge`), then
  let `reach` finish the hand placement. Example, touch your toes:

  ```posecode
  step "Fold" 2.5s settle:
    pelvis: hinge 95
    knees: flex 12
    reach: hand_left ankle_left
    reach: hand_right ankle_right
    ground-lock: feet
    cue "Hinge and reach toward the ankles"
  ```

  A hand sent to a joint of its own body (`ankle_*`, `knee_*`, `wrist_*`,
  `elbow_*`) holds that limb: the palm lies on the skin and the fingers close
  round it. Do not add `fingers:` lines for that, or for a `grip`.

  A hand or fist sent to the floor is also oriented onto its palm or knuckles.
  That explicit surface contact can adjust forearm/wrist roll within ROM, so do
  not fight it with a contradictory palm-facing cue.

- **Props**: `prop chair | wall | bar | box | dip-bars | bench` (top level). The chair
  sits behind the figure (sit-to-stand, box squat), the wall behind that (wall
  sit), the bar overhead, the box in front (step-ups), and the dip bars either
  side at hip-press height (`grip: hands bars` + elbow flex = triceps dips).
- **Pins**: `pin: <effector> <anchor>` moves the whole BODY so the effector sits
  on the anchor (vs `reach`, which moves just the limb). Use one primary pin for
  body translation: `pin: foot_right box` can support a step-up, and
  `pin: pelvis floor` can keep the pelvis on the mat. Use `grip`, not several
  simultaneous hand pins, for a bar or rails.
- **Grips**: `grip: hands bar` or `grip: hands bars` is the dedicated two-hand
  prop contact. It assigns separate left/right anchors, solves both arms, and
  closes the fingers. Declare `prop bar` or `prop dip-bars` first. Prefer this
  to multiple pins for a pull-up, hang, or dip. On an overhead bar
  `elbows: pronate 80` gives an overhand grip (pull-up) and `elbows: supinate 0`
  an underhand grip (chin-up). Always author one of them.
- **Shoulder blades**: author `scapulae` when the blades are the point of the
  movement: a shrug, a scapular push-up, a prone Y/T/A raise, or the set at the
  start of a pull-up. Keep the elbows and shoulders still in those phases so the
  blades do the work. For ordinary overhead work, add the header line
  `rhythm scapulohumeral` instead and leave `scapulae` out. It is off by default.

  ```posecode
  posecode exercise "Scapular push-up"
    rig humanoid
    pose start = plank

    step "Sink" 1.3s settle:
      scapulae: retract 20
      ground-lock: hands, feet
      cue "Keep the elbows straight and let the chest sink"

    step "Push away" 1.3s settle:
      scapulae: protract 20
      ground-lock: hands, feet
      cue "Press the floor away and spread the shoulder blades"

    repeat 8
  ```
- **Dance turnout**: `pose start = first-position` for ballet movements that
  must keep the legs externally rotated without twisting planted feet
- **Lying / seated**: `pose start = supine | prone | seated` for floor and mat
  work (glute bridge, dead bug, cobra, seated forward fold). In a supine
  exercise whose torso stays down, add `ground-lock: back` to each phase.
- **Hands**: `fingers: flex 80` makes a fist; curl individual fingers for shapes
  (`index_right: flex 95`). Single-DOF per finger, good for grip and rough
  gesture, not exact sign language.

## Three-point superhero landing

A landing is defined by its contacts, not by a dramatic cue. Keep the existing
front-foot support planted while reach constraints blend the rear knee and
same-side fist down. Once the knee has arrived, hand the whole-body anchor to
that knee and solve the foot and fist independently. Repeat the three contacts
through the hold; never combine a whole-root pin with `ground-lock` in one step.

```posecode
posecode posture "Superhero Three-Point Landing"
  rig humanoid
  pose start = standing

  step "Drop into the landing" 0.55s flow:
    pelvis: hinge 45
    spine: flex 50
    chest: flex 9
    hip_right: flex 84
    knee_right: flex 123
    ankle_right: dorsiflex 15
    hip_left: extend 12
    knee_left: flex 105
    ankle_left: plantarflex 28
    shoulder_left: flex 98
    shoulder_left: abduct 2
    elbow_left: flex 8
    fingers_left: flex 80
    shoulder_right: extend 24
    shoulder_right: abduct 22
    elbow_right: flex 16
    ground-lock: foot_right
    reach: knee_left floor
    reach: fist_left floor
    cue "Drop over the planted right foot as the left knee and fist descend"

  step "Make three-point contact" 0.3s settle:
    neck: extend 25
    pin: knee_left floor
    reach: foot_right floor
    reach: fist_left floor
    cue "Set the left knee and left fist on the floor beside the planted right foot"

  step "Hold the landing" 0.8s linear:
    pin: knee_left floor
    reach: foot_right floor
    reach: fist_left floor
    cue "Hold the three contacts with the free right arm swept behind you"

  step "Recover to standing" 0.9s drive:
    pelvis: hold neutral
    spine: hold neutral
    hips: hold neutral
    knees: hold neutral
    ankles: hold neutral
    neck: hold neutral
    chest: hold neutral
    shoulders: hold neutral
    elbows: flex 0
    fingers_left: hold neutral
    ground-lock: feet
    cue "Press through both feet and return to standing"

  repeat 1
```

## Authoring by domain

The same grammar covers many fields. A few patterns that read well:

- **Anatomy / education**: isolate one joint and sweep it through its range
  (`shoulders: abduct 160` → `0`). Name the plane in the cue. Great for teaching.
- **Physiotherapy**: gentle, single-joint reps; for one-sided work use a
  singular joint (`knee_right: flex 95`) and explicitly plant the stance foot,
  for example `ground-lock: foot_left`.
- **Desk / posture**: slow `stretch` documents with `ground-lock: feet`;
  contrast a "collapsed" phase with a "tall" reset.
- **Sports / martial arts**: short phases (0.2–0.6s); use `flow` through a
  gather/chamber, `drive` for takeoff, and `snap` on the strike or release.

### Dance / choreography

Posecode shines for **showing the movement in your head**. Build a phrase as a
sequence of phases, one per count or musical beat, and let later phases inherit
unset joints:

- **Turnout:** `hips: rotate-out 25–30`.
- **Port de bras (arm positions):** first `shoulders: flex 30, elbows: flex 35`;
  second `shoulders: abduct 85, elbows: flex 16`; fifth/en haut
  `shoulders: flex 160, elbows: flex 20`. Move between them across phases.
- **Plié:** `hips: flex 18, knees: flex 50, ankles: dorsiflex 12`.
- **Relevé:** `ankles: plantarflex 28` (rise onto the balls of the feet).
- **Turn / pirouette:** `turn: 360` (yaw in degrees, absolute). Pair with a
  relevé to spin on the balls of the feet; `turn: 90` for a quarter-turn.
- **Travel across the floor:** `travel: <x> <z>` (metres from the start spot,
  absolute). A box-step traces a square back home:
  `travel: 0.4 0` → `0.4 0.4` → `0 0.4` → `0 0`. A grapevine travels sideways;
  a walk cycle steps forward in +z. Add the stepping legs with FK on top.

Both `turn` and `travel` are **absolute and carried forward** like joint angles,
and both return home on the loop wrap, so phrases resolve cleanly. They work from
**standing** poses only. Name each step by its count (`"5-6 - relevé, arms en
haut"`) so the phrase reads like choreography. To extend a phrase, append more
steps; the figure carries its pose forward. Use `ground-lock: feet` for grounded
phrases (it still lets the figure turn and travel; it only keeps the feet on the
floor vertically).
