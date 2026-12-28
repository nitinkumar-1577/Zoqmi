function canGrantMicrophone({
  webContents,
  permission,
  mediaTypes,
  mediaType,
  listener,
  bar,
  setupWindow,
  setupActive,
  listening,
  liveVoice,
  voiceEnrollmentActive,
} = {}) {
  const requested = Array.isArray(mediaTypes)
    ? mediaTypes
    : typeof mediaType === "string"
      ? [mediaType]
      : [];
  if (
    permission !== "media" ||
    !requested.includes("audio") ||
    requested.includes("video")
  )
    return false;
  if (listener && webContents === listener) return listening === true;
  if (bar && webContents === bar)
    return liveVoice === true || voiceEnrollmentActive === true;
  if (setupWindow && webContents === setupWindow) return setupActive === true;
  return false;
}
function canGrantDisplayCapture({ webContents, permission, bar } = {}) {
  return permission === "display-capture" && !!bar && webContents === bar;
}
module.exports = { canGrantMicrophone, canGrantDisplayCapture };
