!macro NSIS_HOOK_PREINSTALL
  ; Gracefully close any running tray instance before upgrading so the binary is never locked
  nsExec::ExecToLog 'taskkill /F /IM bridgerdroid-desktop.exe'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BridgerDroid Private LAN"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BridgerDroid Private LAN" dir=in action=allow profile=private protocol=TCP localport=53317,53318,53321-53326 program="$INSTDIR\bridgerdroid-desktop.exe" enable=yes'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BridgerDroid Private LAN" dir=in action=allow profile=private protocol=UDP localport=53317,53321-53325 program="$INSTDIR\bridgerdroid-desktop.exe" enable=yes'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BridgerDroid" '"$INSTDIR\bridgerdroid-desktop.exe" --minimized'
  WriteRegStr HKCU "Software\Classes\*\shell\BridgerDroidSend" "" "Send to Phone (BridgerDroid)"
  WriteRegStr HKCU "Software\Classes\*\shell\BridgerDroidSend" "Icon" "$INSTDIR\bridgerdroid-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\*\shell\BridgerDroidSend\command" "" '"$INSTDIR\bridgerdroid-desktop.exe" --send-file "%1"'
  nsExec::ExecToLog 'regsvr32.exe /s "$INSTDIR\bridgerdroid_vcam.dll"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::ExecToLog 'taskkill /F /IM bridgerdroid-desktop.exe'
  nsExec::ExecToLog 'regsvr32.exe /u /s "$INSTDIR\bridgerdroid_vcam.dll"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BridgerDroid Private LAN"'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BridgerDroid"
  DeleteRegKey HKCU "Software\Classes\*\shell\BridgerDroidSend"
!macroend
