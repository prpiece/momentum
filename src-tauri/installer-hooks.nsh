; NSIS hooks for the Windows installer (PLAN D383).
; An AI agent connected through `momentum-cli mcp` keeps momentum-cli.exe running, and Windows
; won't overwrite a running exe, so updates failed with "Can't write ... momentum-cli.exe".
; Stop it before files are copied; the agent's app starts it again when it next calls Momentum.
!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /F /IM momentum-cli.exe'
  Pop $0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'taskkill /F /IM momentum-cli.exe'
  Pop $0
!macroend
