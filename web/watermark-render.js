/**
 * CLIP AI watermark rendering helpers.
 * The watermark is branded and can be static or move gently between corners.
 */
export function buildWatermarkOverlayFilter(mode = "static") {
  if (mode === "moving") {
    return "[1:v]format=rgba[mark];[0:v][mark]overlay=x='abs((W-w-24)*sin(t*0.42))+12':y='abs((H-h-24)*sin(t*0.31))+12':eval=frame";
  }
  return "[1:v]format=rgba[mark];[0:v][mark]overlay=W-w-24:H-h-24";
}

export function getWatermarkModeForEntitlement(entitlement = {}) {
  return entitlement.removeWatermark === true ? "none" : entitlement.watermarkMode === "moving" ? "moving" : "static";
}
