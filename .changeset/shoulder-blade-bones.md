---
"posecode-parser": minor
"posecode-render": minor
"posecode-mcp": minor
---

Add shoulder-blade movement. `scapulae`, `scapula_left`, and `scapula_right` accept `protract`, `retract`, `elevate`, and `depress`, with their own range-of-motion limits. A blade carries the shoulder joint without swinging the arm. The optional header line `rhythm scapulohumeral` makes the blades follow the arms as they rise. Existing documents render the same shoulders, BVH, glTF, and UniMate exports include the two new bones, and custom characters without Mixamo clavicle bones still load.
