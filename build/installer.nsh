; The task belongs only to this application and must not remain after uninstallation.
; An upgrade runs this same uninstaller (isUpdated), and the task must survive it: delete it only on a real uninstall.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::ExecToLog '"$SYSDIR\schtasks.exe" /Delete /TN "${PRODUCT_NAME} - actualizar datos" /F'
  ${endIf}
!macroend
