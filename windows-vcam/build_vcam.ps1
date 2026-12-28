$ErrorActionPreference = "Stop"
$vcvars = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path $vcvars)) {
    throw "MSVC vcvars64.bat not found at $vcvars"
}
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cmd = "`"$vcvars`" && cd /d `"$dir`" && cl /nologo /LD /O2 /EHsc /std:c++17 /DUNICODE /D_UNICODE bridgerdroid_vcam.cpp /Fe:bridgerdroid_vcam.dll /link /DEF:bridgerdroid_vcam.def"
cmd /c $cmd
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Remove-Item "$dir\*.obj","$dir\*.exp","$dir\*.lib" -ErrorAction SilentlyContinue
$tauriDst = Join-Path (Split-Path -Parent $dir) "desktop\src-tauri\bridgerdroid_vcam.dll"
Copy-Item "$dir\bridgerdroid_vcam.dll" $tauriDst -Force
Get-Item "$dir\bridgerdroid_vcam.dll", $tauriDst | Select-Object FullName, Length
