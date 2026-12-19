!macro NSIS_HOOK_POSTINSTALL
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BirdgerDroid Private LAN"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BirdgerDroid Private LAN" dir=in action=allow profile=private protocol=TCP localport=53317 program="$INSTDIR\birdgerdroid-desktop.exe" enable=yes'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BirdgerDroid Private LAN" dir=in action=allow profile=private protocol=UDP localport=53317 program="$INSTDIR\birdgerdroid-desktop.exe" enable=yes'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BirdgerDroid Private LAN" dir=in action=allow profile=private protocol=TCP localport=53318 program="$INSTDIR\birdgerdroid-desktop.exe" enable=yes'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BirdgerDroid" '"$INSTDIR\birdgerdroid-desktop.exe" --minimized'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BirdgerDroid Private LAN"'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BirdgerDroid"
!macroend
