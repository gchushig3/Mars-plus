# Writes a manifest for the existing files, also used by the full terrain export.
# AI-assisted (OpenAI Codex).
function Write-SiteManifest([string]$outDir, [string]$SiteId, [string]$ParamsVersion) {
  $terrain = Get-Content -LiteralPath (Join-Path $outDir 'terrain-2m.json') -Raw | ConvertFrom-Json
  if ($terrain.paramsVersion -ne $ParamsVersion) {
    throw 'Terrain parameters changed. Run the full web-data export before updating the manifest.'
  }
  $sources = @{
    'terrain-2m.bin' = 'HiRISE 1 m DTM (USGS Astrogeology, Mars 2020 TRN) + HiRISE 25 cm orthoimage + Stack et al. 2020'
    'routes.json' = 'MARS+ route engine (pipeline/03-model/RouteEngine.cs); rover path: NASA MMGIS M20 waypoints'
    'stops.json' = 'MARS+ workspace search around Robine/Malay rover positions (NASA MMGIS M20)'
    'geology.geojson' = 'Stack et al. 2020 (CC BY 4.0)'; 'weather-issole.json' = 'MEDA, NASA PDS Atmospheres'
    'radiation-oct2021.json' = 'MSL RAD, NASA PDS PPI'
    'overlays/base-ortho-2m.png' = 'HiRISE orthomosaic (NASA/JPL/University of Arizona; USGS Mars 2020 TRN)'
  }
  if ($SiteId -eq 'jezero-rimplas') {
    $sources['stops.json'] = 'MARS+ workspace search around the Rimplas rover position, NASA MMGIS waypoint 9/2982 (sol 343)'
    $sources['weather-issole.json'] = 'MEDA, NASA PDS Atmospheres; Issole reference in Jezero, shared with the Issole package'
  }
  $files = Get-ChildItem $outDir -Recurse -File | Where-Object { $_.Name -ne 'manifest.json' } | Sort-Object FullName
  $entries = foreach ($f in $files) {
    $rel = $f.FullName.Substring($outDir.Length + 1).Replace('\', '/')
    $src = if ($sources.ContainsKey($rel)) { $sources[$rel] } else { 'Derived by MARS+ pipeline' }
    [ordered]@{ file = $rel; bytes = $f.Length; sha256 = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant(); source = $src }
  }
  Write-Utf8NoBom (Join-Path $outDir 'manifest.json') ([ordered]@{ schemaVersion = 1; site = $SiteId; generated = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ'); paramsVersion = $ParamsVersion; files = @($entries) } | ConvertTo-Json -Depth 4)
  Write-Step ("Manifest written: {0} files in {1}" -f $entries.Count, $outDir)
}
