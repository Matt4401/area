#!/usr/bin/env bash
# PostToolUse(Bash): remind the agent to run the fix-conflicts skill when git output shows a conflict.
input=$(cat)
if printf '%s' "$input" | grep -qE 'CONFLICT \(|Automatic merge failed|could not apply|Resolve all conflicts manually'; then
  echo '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"Git reported a merge conflict. Invoke the fix-conflicts skill now (Skill tool) before doing anything else."}}'
fi
