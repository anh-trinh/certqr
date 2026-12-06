---
paths: ["services/render/**"]
---

- The renderer treats template HTML as hostile. JavaScript stays disabled; every request except data: URLs is aborted.
- The render function has no internet route; never add NAT, egress or a fetch from template content.
