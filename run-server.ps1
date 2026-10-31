<#
    Gana Caption Studio - Local Web Server & API Gateway
    Zero external dependencies - runs on Windows PowerShell using .NET HttpListener and HttpClient.
    Handles static assets and secure server-side proxy for ElevenLabs Scribe and Sarvam AI APIs.
#>

$folder = $PSScriptRoot

# Load .env.local or .env if present
$envFile = Join-Path $folder ".env.local"
if (-not (Test-Path $envFile)) {
    $envFile = Join-Path $folder ".env"
}

$envVars = @{}
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $key = $parts[0].Trim()
            $val = $parts[1].Trim()
            $envVars[$key] = $val
            [System.Environment]::SetEnvironmentVariable($key, $val, "Process")
        }
    }
}

$port = if ($envVars["PORT"]) { [int]$envVars["PORT"] } else { 3000 }
$prefix = "http://localhost:$port/"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)

function Send-JsonResponse($response, $statusCode, $obj) {
    $json = ConvertTo-Json -InputObject $obj -Depth 10 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $response.StatusCode = $statusCode
    $response.ContentType = "application/json; charset=utf-8"
    $response.AddHeader("Access-Control-Allow-Origin", "*")
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.Close()
}

try {
    $listener.Start()
    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "  Gana Caption Studio is running at: $prefix" -ForegroundColor Green
    Write-Host "  - Google Gemini API: $(if ($envVars['GEMINI_API_KEY']) { 'CONFIGURED [OK]' } else { 'FREE KEY NEEDED' })" -ForegroundColor Yellow
    Write-Host "  - Sarvam AI API:     $(if ($envVars['SARVAM_API_KEY']) { 'CONFIGURED [OK]' } else { 'KEY NEEDED' })" -ForegroundColor Yellow
    Write-Host "  - Groq Whisper API:  $(if ($envVars['GROQ_API_KEY']) { 'CONFIGURED [OK]' } else { 'FREE KEY NEEDED' })" -ForegroundColor Yellow
    Write-Host "  - ElevenLabs API:    $(if ($envVars['ELEVENLABS_API_KEY']) { 'CONFIGURED [OK]' } else { 'NOT CONFIGURED' })" -ForegroundColor Yellow
    Write-Host "  Press Ctrl+C in this PowerShell window to stop." -ForegroundColor Gray
    Write-Host "==========================================================" -ForegroundColor Cyan

    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        # CORS preflight
        if ($request.HttpMethod -eq "OPTIONS") {
            $response.StatusCode = 204
            $response.AddHeader("Access-Control-Allow-Origin", "*")
            $response.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            $response.AddHeader("Access-Control-Allow-Headers", "Content-Type, Authorization")
            $response.Close()
            continue
        }

        $rawPath = $request.Url.LocalPath

        # API: /api/config
        if ($rawPath -eq "/api/config" -and $request.HttpMethod -eq "GET") {
            $currentEleven = [System.Environment]::GetEnvironmentVariable("ELEVENLABS_API_KEY")
            $currentSarvam = [System.Environment]::GetEnvironmentVariable("SARVAM_API_KEY")
            Send-JsonResponse $response 200 @{
                elevenlabsConfigured = -not [string]::IsNullOrWhiteSpace($currentEleven)
                sarvamConfigured = -not [string]::IsNullOrWhiteSpace($currentSarvam)
            }
            continue
        }

        # API: /api/save-config
        if ($rawPath -eq "/api/save-config" -and $request.HttpMethod -eq "POST") {
            try {
                $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
                $body = $reader.ReadToEnd()
                $config = ConvertFrom-Json $body

                if ($config.elevenlabsApiKey -ne $null) {
                    $envVars["ELEVENLABS_API_KEY"] = $config.elevenlabsApiKey
                    [System.Environment]::SetEnvironmentVariable("ELEVENLABS_API_KEY", $config.elevenlabsApiKey, "Process")
                }
                if ($config.sarvamApiKey -ne $null) {
                    $envVars["SARVAM_API_KEY"] = $config.sarvamApiKey
                    [System.Environment]::SetEnvironmentVariable("SARVAM_API_KEY", $config.sarvamApiKey, "Process")
                }

                # Persist to .env.local
                $lines = @(
                    "# Local development secrets",
                    "ELEVENLABS_API_KEY=$($envVars['ELEVENLABS_API_KEY'])",
                    "SARVAM_API_KEY=$($envVars['SARVAM_API_KEY'])",
                    "PORT=$port"
                )
                Set-Content -Path (Join-Path $folder ".env.local") -Value ($lines -join "`r`n")

                Send-JsonResponse $response 200 @{ success = $true; message = "Configuration saved successfully." }
            } catch {
                Send-JsonResponse $response 500 @{ success = $false; error = $_.Exception.Message }
            }
            continue
        }

        # API: /api/transcribe
        if ($rawPath -eq "/api/transcribe" -and $request.HttpMethod -eq "POST") {
            $provider = $request.QueryString["provider"]
            if ([string]::IsNullOrEmpty($provider)) { $provider = "elevenlabs" }
            $language = $request.QueryString["language"]
            if ([string]::IsNullOrEmpty($language)) { $language = "telugu" }

            if ($provider -eq "elevenlabs") {
                $apiKey = [System.Environment]::GetEnvironmentVariable("ELEVENLABS_API_KEY")
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonResponse $response 400 @{
                        success = $false
                        configured = $false
                        error = "ELEVENLABS_API_KEY is not configured. Please add your API key in .env.local or click Settings in Gana Studio."
                    }
                    continue
                }

                try {
                    # Read binary audio data from request
                    $memStream = New-Object System.IO.MemoryStream
                    $request.InputStream.CopyTo($memStream)
                    $audioBytes = $memStream.ToArray()

                    if ($audioBytes.Length -eq 0) {
                        Send-JsonResponse $response 400 @{ success = $false; error = "Empty audio payload received." }
                        continue
                    }

                    # Prepare multipart form upload for ElevenLabs
                    $boundary = [System.Guid]::NewGuid().ToString()
                    $client = New-Object System.Net.Http.HttpClient
                    $client.DefaultRequestHeaders.Add("xi-api-key", $apiKey)

                    $content = New-Object System.Net.Http.MultipartFormDataContent($boundary)

                    # Add file content
                    $byteContent = New-Object System.Net.Http.ByteArrayContent($audioBytes)
                    $byteContent.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("audio/wav")
                    $content.Add($byteContent, "file", "audio.wav")

                    # Add model_id
                    $modelContent = New-Object System.Net.Http.StringContent("scribe_v1")
                    $content.Add($modelContent, "model_id")

                    # Add timestamps_granularity
                    $granContent = New-Object System.Net.Http.StringContent("word")
                    $content.Add($granContent, "timestamps_granularity")

                    # Language code
                    if ($language -eq "telugu") {
                        $langContent = New-Object System.Net.Http.StringContent("tel")
                        $content.Add($langContent, "language_code")
                    } elseif ($language -eq "english") {
                        $langContent = New-Object System.Net.Http.StringContent("eng")
                        $content.Add($langContent, "language_code")
                    } elseif ($language -eq "hindi") {
                        $langContent = New-Object System.Net.Http.StringContent("hin")
                        $content.Add($langContent, "language_code")
                    }

                    $apiResponse = $client.PostAsync("https://api.elevenlabs.io/v1/speech-to-text", $content).GetAwaiter().GetResult()
                    $respBody = $apiResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult()

                    if ($apiResponse.IsSuccessStatusCode) {
                        $data = ConvertFrom-Json $respBody
                        Send-JsonResponse $response 200 @{
                            success = $true
                            provider = "elevenlabs"
                            data = $data
                        }
                    } else {
                        Send-JsonResponse $response 502 @{
                            success = $false
                            error = "ElevenLabs API error: $respBody"
                            statusCode = [int]$apiResponse.StatusCode
                        }
                    }
                } catch {
                    Send-JsonResponse $response 500 @{ success = $false; error = "Transcription failed: $($_.Exception.Message)" }
                }
                continue
            } elseif ($provider -eq "sarvam") {
                $apiKey = [System.Environment]::GetEnvironmentVariable("SARVAM_API_KEY")
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonResponse $response 400 @{
                        success = $false
                        configured = $false
                        error = "SARVAM_API_KEY is not configured. Please add your API key in .env.local or click Settings in Gana Studio."
                    }
                    continue
                }

                # Sarvam AI implementation
                try {
                    $memStream = New-Object System.IO.MemoryStream
                    $request.InputStream.CopyTo($memStream)
                    $audioBytes = $memStream.ToArray()

                    $boundary = [System.Guid]::NewGuid().ToString()
                    $client = New-Object System.Net.Http.HttpClient
                    $client.DefaultRequestHeaders.Add("api-subscription-key", $apiKey)

                    $content = New-Object System.Net.Http.MultipartFormDataContent($boundary)
                    $byteContent = New-Object System.Net.Http.ByteArrayContent($audioBytes)
                    $byteContent.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("audio/wav")
                    $content.Add($byteContent, "file", "audio.wav")

                    $modelContent = New-Object System.Net.Http.StringContent("saaras:v1")
                    $content.Add($modelContent, "model")

                    $langCode = if ($language -eq "telugu") { "te-IN" } elseif ($language -eq "hindi") { "hi-IN" } else { "en-IN" }
                    $langContent = New-Object System.Net.Http.StringContent($langCode)
                    $content.Add($langContent, "language_code")

                    $apiResponse = $client.PostAsync("https://api.sarvam.ai/speech-to-text", $content).GetAwaiter().GetResult()
                    $respBody = $apiResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult()

                    if ($apiResponse.IsSuccessStatusCode) {
                        $data = ConvertFrom-Json $respBody
                        Send-JsonResponse $response 200 @{
                            success = $true
                            provider = "sarvam"
                            data = $data
                        }
                    } else {
                        Send-JsonResponse $response 502 @{
                            success = $false
                            error = "Sarvam AI API error: $respBody"
                            statusCode = [int]$apiResponse.StatusCode
                        }
                    }
                } catch {
                    Send-JsonResponse $response 500 @{ success = $false; error = "Sarvam transcription failed: $($_.Exception.Message)" }
                }
                continue
            } else {
                Send-JsonResponse $response 400 @{ success = $false; error = "Unknown provider: $provider" }
                continue
            }
        }

        # Static File Serving
        $path = $rawPath.TrimStart('/')
        if ([string]::IsNullOrEmpty($path)) { $path = "index.html" }
        $filePath = Join-Path $folder $path

        if (Test-Path $filePath -PathType Leaf) {
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            
            $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
            $mime = switch ($ext) {
                ".html" { "text/html; charset=utf-8" }
                ".css"  { "text/css; charset=utf-8" }
                ".js"   { "application/javascript; charset=utf-8" }
                ".svg"  { "image/svg+xml" }
                ".json" { "application/json" }
                ".webm" { "video/webm" }
                ".mp4"  { "video/mp4" }
                ".wav"  { "audio/wav" }
                Default { "application/octet-stream" }
            }

            $response.ContentType = $mime
            $response.ContentLength64 = $bytes.Length
            $response.AddHeader("Access-Control-Allow-Origin", "*")
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $response.StatusCode = 404
            $errBytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
            $response.OutputStream.Write($errBytes, 0, $errBytes.Length)
        }
        $response.Close()
    }
}
finally {
    $listener.Stop()
    $listener.Close()
}
