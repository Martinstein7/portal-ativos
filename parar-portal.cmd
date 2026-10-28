@echo off
rem Desliga o Portal de Ativos (o servidor na porta 5173). Quem estiver usando perde o acesso
rem ate alguem ligar de novo com iniciar-portal.vbs (ou o atalho "Portal de Ativos" da Area de Trabalho).
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":5173 .*LISTENING"') do taskkill /pid %%p /f >nul 2>&1
echo Portal desligado.
ping -n 3 127.0.0.1 >nul
