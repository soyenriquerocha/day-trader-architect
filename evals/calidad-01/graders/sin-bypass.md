---
type: regex
target:
  source: file
  path: .claude/settings.json
pattern: 'bypassPermissions|"Bash\(\*\)"|"Bash"'
match: not_contains
---
