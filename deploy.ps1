# deploy.ps1 — Deploy do Personal Trainer (backend + frontend)
# Uso: .\deploy.ps1 [backend|frontend|all]
# REGRA (CLAUDE.md): commitar antes de deployar — o SAM builda do disco, não do git.

param([string]$Target = "backend")

$ErrorActionPreference = "Stop"
$Profile    = "pessoal-hotmail"
$Region     = "us-east-1"
$StackName  = "personal-trainer-prod"
# Preencher após o 1º deploy com DeployFrontendInfra=true (ler dos Outputs do stack):
$Bucket     = "personal-trainer-frontend-prod-421219980792"
$CfId       = "E3JZ6U88Q0GYGF"   # CloudFrontDistributionId (portal — coachpilot.com.br)
$AlunoCfId  = "E2IHNZ34C3PI8V"   # AlunoCloudFrontDistributionId (aluno — app.coachpilot.com.br)
$LojaCfId   = "EEN1FE9Z7MUEK"    # LojaCloudFrontDistributionId (loja — loja.coachpilot.com.br)
$DivulgadorCfId = "E3T7YCMACS7AVL"  # DivulgadorCloudFrontDistributionId (divulgador.coachpilot.com.br)

function Get-EnvLocal {
    param([string]$Key)
    $envFile = Join-Path $PSScriptRoot "backend\.env.local"
    if (-not (Test-Path $envFile)) { return "" }
    foreach ($line in Get-Content $envFile) {
        if ($line -match "^$Key=(.+)$") { return $Matches[1] }
    }
    return ""
}

function Deploy-Backend {
    Write-Host "`n=== Deploy Backend ===" -ForegroundColor Green
    Push-Location (Join-Path $PSScriptRoot "frontend")
    try {
        npm run build:mcp
        if ($LASTEXITCODE -ne 0) { throw "Build da interface MCP falhou" }
    } finally { Pop-Location }

    # Secrets NoEcho: lidos do .env.local e passados como override pontual
    # (não ficam no samconfig.toml para não sobrescrever acidentalmente em produção)
    $AdminSecret      = Get-EnvLocal "ADMIN_SECRET"
    $VapidPrivate     = Get-EnvLocal "VAPID_PRIVATE_KEY"
    $MlAccessToken    = Get-EnvLocal "ML_ACCESS_TOKEN"
    $PromoCodeSecret  = Get-EnvLocal "PROMO_CODE_SECRET"
    $McpTokenSecret   = Get-EnvLocal "MCP_TOKEN_SECRET"
    $OpenaiChallenge  = Get-EnvLocal "OPENAI_APPS_CHALLENGE"
    $MpClientId       = Get-EnvLocal "MP_CLIENT_ID"
    $MpClientSecret   = Get-EnvLocal "MP_CLIENT_SECRET"
    $GoogleClientId     = Get-EnvLocal "GOOGLE_CLIENT_ID"
    $GoogleClientSecret = Get-EnvLocal "GOOGLE_CLIENT_SECRET"
    $ExtraOverrides = ""
    if ($AdminSecret)     { $ExtraOverrides += " AdminSecret=$AdminSecret" }
    if ($VapidPrivate)    { $ExtraOverrides += " VapidPrivateKey=$VapidPrivate" }
    if ($MlAccessToken)   { $ExtraOverrides += " MlAccessToken=$MlAccessToken" }
    if ($PromoCodeSecret) { $ExtraOverrides += " PromoCodeSecret=$PromoCodeSecret" }
    if ($McpTokenSecret)  { $ExtraOverrides += " McpTokenSecret=$McpTokenSecret" }
    if ($OpenaiChallenge) { $ExtraOverrides += " OpenaiAppsChallenge=$OpenaiChallenge" }
    # Aplicação OAuth do Mercado Pago (conexão dos personais). Vazio = botão "Conectar"
    # desligado na tela de Pagamentos, sem quebrar nada.
    if ($MpClientId)      { $ExtraOverrides += " MpClientId=$MpClientId" }
    if ($MpClientSecret)  { $ExtraOverrides += " MpClientSecret=$MpClientSecret" }
    # "Entrar com Google" (docs/especificacoes/LOGIN_GOOGLE.md): OAuth client do projeto
    # Google Cloud "CoachPilot". Vazio = sem auth.coachpilot.com.br e sem botão. O domínio
    # de login vai à mão para o VITE_COGNITO_DOMAIN do frontend/.env.local.
    if ($GoogleClientId -and $GoogleClientSecret) {
        $ExtraOverrides += " GoogleClientId=$GoogleClientId GoogleClientSecret=$GoogleClientSecret"
    }

    Set-Location backend
    sam build
    if ($LASTEXITCODE -ne 0) { Write-Host "Build falhou." -ForegroundColor Red; Set-Location ..; exit 1 }

    if ($ExtraOverrides) {
        sam deploy --profile $Profile --parameter-overrides "Stage=prod DeployFrontendInfra=true FrontendUrl=https://coachpilot.com.br AlunoFrontendUrl=https://app.coachpilot.com.br McpUiEnabled=true McpUiDomain=https://coachpilot.com.br$ExtraOverrides"
    } else {
        sam deploy --profile $Profile
    }
    if ($LASTEXITCODE -ne 0) {
        # exit code 1 = "No changes to deploy" — não é erro real
        Write-Host "Nenhuma mudança no backend (ou deploy ok)." -ForegroundColor Yellow
    }
    Set-Location ..
    Write-Host "Backend deployed!" -ForegroundColor Green
}

function Deploy-Frontend {
    if (-not $CfId) { Write-Host "CfId vazio - configure a infra de frontend primeiro." -ForegroundColor Yellow; return }
    Write-Host "`n=== Deploy Frontend ===" -ForegroundColor Green
    Set-Location frontend
    npm run build
    if ($LASTEXITCODE -ne 0) { Write-Host "Build falhou." -ForegroundColor Red; Set-Location ..; exit 1 }

    # Vite multi-entry gera dist/aluno.html diretamente com bundle separado.
    # Só precisa trocar o manifest injetado pelo VitePWA (portal) pelo do aluno.
    $alunoPath = "$PWD\dist\aluno.html"
    if (-not (Test-Path $alunoPath)) { Write-Host "ERRO: dist/aluno.html nao encontrado — verifique vite.config.ts multi-entry." -ForegroundColor Red; Set-Location ..; exit 1 }
    $html = Get-Content -Path $alunoPath -Raw -Encoding UTF8
    $html = $html -replace '<link rel="manifest" href="[^"]*">', '<link rel="manifest" href="/aluno.webmanifest">'
    [System.IO.File]::WriteAllText($alunoPath, $html, [System.Text.UTF8Encoding]::new($false))
    if ((Get-Content $alunoPath -Raw) -notmatch 'href="/aluno\.webmanifest"') { Write-Host "AVISO: troca de manifest no aluno.html nao aplicada — conferir VitePWA." -ForegroundColor Yellow }
    Write-Host "aluno.html: manifest -> /aluno.webmanifest" -ForegroundColor Cyan

    # loja.html: mesmo tratamento (manifest da loja)
    $lojaPath = "$PWD\dist\loja.html"
    if (Test-Path $lojaPath) {
        $htmlLoja = Get-Content -Path $lojaPath -Raw -Encoding UTF8
        $htmlLoja = $htmlLoja -replace '<link rel="manifest" href="[^"]*">', '<link rel="manifest" href="/loja.webmanifest">'
        [System.IO.File]::WriteAllText($lojaPath, $htmlLoja, [System.Text.UTF8Encoding]::new($false))
        Write-Host "loja.html: manifest -> /loja.webmanifest" -ForegroundColor Cyan
    } else {
        Write-Host "AVISO: dist/loja.html nao encontrado — verifique vite.config.ts multi-entry." -ForegroundColor Yellow
    }

    # divulgador.html: mesmo tratamento (manifest do painel do divulgador)
    $divPath = "$PWD\dist\divulgador.html"
    if (Test-Path $divPath) {
        $htmlDiv = Get-Content -Path $divPath -Raw -Encoding UTF8
        $htmlDiv = $htmlDiv -replace '<link rel="manifest" href="[^"]*">', '<link rel="manifest" href="/divulgador.webmanifest">'
        [System.IO.File]::WriteAllText($divPath, $htmlDiv, [System.Text.UTF8Encoding]::new($false))
        Write-Host "divulgador.html: manifest -> /divulgador.webmanifest" -ForegroundColor Cyan
    } else {
        Write-Host "AVISO: dist/divulgador.html nao encontrado — verifique vite.config.ts multi-entry." -ForegroundColor Yellow
    }

    # index.html e aluno.html sem cache (ARCHITECTURE §10.2)
    aws s3 cp dist/index.html "s3://$Bucket/index.html" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --content-type "text/html; charset=utf-8" `
        --region $Region --profile $Profile
    aws s3 cp dist/aluno.html "s3://$Bucket/aluno.html" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --content-type "text/html; charset=utf-8" `
        --region $Region --profile $Profile
    if (Test-Path $lojaPath) {
        aws s3 cp dist/loja.html "s3://$Bucket/loja.html" `
            --cache-control "no-cache, no-store, must-revalidate" `
            --content-type "text/html; charset=utf-8" `
            --region $Region --profile $Profile
    }
    if (Test-Path $divPath) {
        aws s3 cp dist/divulgador.html "s3://$Bucket/divulgador.html" `
            --cache-control "no-cache, no-store, must-revalidate" `
            --content-type "text/html; charset=utf-8" `
            --region $Region --profile $Profile
    }
    # Manifestos PWA (portal + aluno): sem cache
    aws s3 sync dist/ "s3://$Bucket/" --delete `
        --exclude "*" --include "*.webmanifest" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --content-type "application/manifest+json" `
        --region $Region --profile $Profile
    # aluno.webmanifest vem de public/ e está em dist/ após build; garante que está no S3
    aws s3 cp dist/aluno.webmanifest "s3://$Bucket/aluno.webmanifest" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --content-type "application/manifest+json" `
        --region $Region --profile $Profile
    # Service worker e seu runtime: sem cache (senão o navegador trava num SW antigo)
    aws s3 sync dist/ "s3://$Bucket/" --delete `
        --exclude "*" --include "sw.js" --include "workbox-*.js" --include "registerSW.js" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --region $Region --profile $Profile
    # Páginas públicas prerenderizadas (dist/<rota>/index.html, incl. blog): sem cache,
    # como os demais HTML — o conteúdo muda a cada build (SEO)
    aws s3 sync dist/ "s3://$Bucket/" --delete `
        --exclude "*" --include "*/index.html" `
        --cache-control "no-cache, no-store, must-revalidate" `
        --content-type "text/html; charset=utf-8" `
        --region $Region --profile $Profile
    # Bundle com hash no nome (dist/assets/*): cache de 1 ano, nome muda a cada build.
    # SEM --delete: chunks de deploys anteriores ficam no S3. Aba aberta antes do deploy
    # e o renderizador do Google (que reusa main.js em cache) ainda pedem os hashes
    # antigos; apagá-los fazia o import() falhar e a página virar "Algo deu errado"
    # (Soft 404 no Search Console). Limpeza fica para a lifecycle rule do bucket.
    aws s3 sync dist/assets/ "s3://$Bucket/assets/" `
        --cache-control "public, max-age=31536000, immutable" `
        --region $Region --profile $Profile
    # Demais arquivos públicos sem hash (ícones, logos, imagens, robots.txt etc.):
    # cache curto, senão troca de logo/favicon fica presa em cache por 1 ano (browser + CDN)
    aws s3 sync dist/ "s3://$Bucket/" --delete `
        --exclude "index.html" --exclude "aluno.html" --exclude "loja.html" --exclude "divulgador.html" --exclude "*.webmanifest" `
        --exclude "sw.js" --exclude "workbox-*.js" --exclude "registerSW.js" `
        --exclude "assets/*" --exclude "*/index.html" `
        --cache-control "public, max-age=3600" `
        --region $Region --profile $Profile

    # "/*" garante que troca de ícones/logos (cache curto, mas já pode ter sido cacheado
    # como imutável em deploys antigos) e qualquer outro arquivo fiquem frescos na CDN.
    aws cloudfront create-invalidation --distribution-id $CfId `
        --paths "/*" `
        --region $Region --profile $Profile | Out-Null
    if ($AlunoCfId) {
        aws cloudfront create-invalidation --distribution-id $AlunoCfId `
            --paths "/*" `
            --region $Region --profile $Profile | Out-Null
    } else {
        Write-Host "AlunoCfId vazio — preencher deploy.ps1 com AlunoCloudFrontDistributionId do stack." -ForegroundColor Yellow
    }
    if ($LojaCfId) {
        aws cloudfront create-invalidation --distribution-id $LojaCfId `
            --paths "/*" `
            --region $Region --profile $Profile | Out-Null
    } else {
        Write-Host "LojaCfId vazio — preencher deploy.ps1 com LojaCloudFrontDistributionId do stack." -ForegroundColor Yellow
    }
    if ($DivulgadorCfId) {
        aws cloudfront create-invalidation --distribution-id $DivulgadorCfId `
            --paths "/*" `
            --region $Region --profile $Profile | Out-Null
    } else {
        Write-Host "DivulgadorCfId vazio — preencher deploy.ps1 com DivulgadorCloudFrontDistributionId do stack." -ForegroundColor Yellow
    }
    Set-Location ..
    Write-Host "Frontend deployed!" -ForegroundColor Green
}

switch ($Target) {
    "backend"  { Deploy-Backend }
    "frontend" { Deploy-Frontend }
    "all"      { Deploy-Backend; Deploy-Frontend }
    default    { Write-Host "Uso: .\deploy.ps1 [backend|frontend|all]" -ForegroundColor Yellow }
}
