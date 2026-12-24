param(
    [Parameter(Mandatory = $true)]
    [string]$ImagePath
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.IsGenericMethodDefinition -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    -not $_.IsGenericMethodDefinition -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function Await([object]$WinRtTask, [Type]$ResultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    try {
        $netTask.Wait(-1) | Out-Null
    }
    catch {
        if ($_.Exception.InnerException) { throw $_.Exception.InnerException }
        throw
    }
    return $netTask.Result
}

function AwaitAction([object]$WinRtAction) {
    $netTask = $asTaskAction.Invoke($null, @($WinRtAction))
    try {
        $netTask.Wait(-1) | Out-Null
    }
    catch {
        if ($_.Exception.InnerException) { throw $_.Exception.InnerException }
        throw
    }
}

function Recognize-RandomAccessStream([object]$ras, [object]$engine) {
    $decoder = $null
    $rawBitmap = $null
    $bitmap = $null
    try {
        $ras.Seek(0)
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $rawBitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert(
            $rawBitmap,
            [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
        )
        $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        if ($result -and $result.Lines) {
            foreach ($line in $result.Lines) {
                Write-Output $line.Text
            }
        }
    }
    finally {
        if ($bitmap) { $bitmap.Dispose() }
        if ($rawBitmap) { $rawBitmap.Dispose() }
    }
}

$fs = $null
$ras = $null
try {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $engine) {
        $lang = [Windows.Globalization.Language]::new('en-US')
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    }

    $resolved = (Resolve-Path -LiteralPath $ImagePath).Path
    $fs = [System.IO.File]::OpenRead($resolved)
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)

    if ($resolved.ToLower().EndsWith('.pdf')) {
        [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
        [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
        [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

        $pdfDoc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($ras)) ([Windows.Data.Pdf.PdfDocument])
        $maxPages = [Math]::Min([int]$pdfDoc.PageCount, 4)
        for ($i = 0; $i -lt $maxPages; $i++) {
            $page = $pdfDoc.GetPage([uint32]$i)
            $pageStream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
            $opts = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
            $targetW = [uint32][Math]::Max(1600, [Math]::Round($page.Size.Width * 2.5))
            $opts.DestinationWidth = $targetW
            AwaitAction ($page.RenderToStreamAsync($pageStream, $opts))
            Recognize-RandomAccessStream $pageStream $engine
            $pageStream.Dispose()
            $page.Dispose()
        }
        $pdfDoc = $null
        [GC]::Collect()
        [GC]::WaitForPendingFinalizers()
    }
    else {
        Recognize-RandomAccessStream $ras $engine
    }
}
catch {
    Write-Error ($_.Exception.GetType().FullName + ': ' + $_.Exception.Message + ' at ' + $_.InvocationInfo.ScriptLineNumber)
    exit 1
}
finally {
    if ($ras) { $ras.Dispose() }
    if ($fs) { $fs.Dispose() }
}
[Environment]::Exit(0)
