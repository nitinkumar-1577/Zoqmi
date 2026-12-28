function canGrantMicrophone({
  webContents,
  permission,
  mediaTypes,
  listener,
  bar,
  listening,
  liveVoice,
  setupActive,
} = {}) {
  if (
    permission !== "media" ||
    !Array.isArray(mediaTypes) ||
    !mediaTypes.includes("audio") ||
    mediaTypes.includes("video")
  )
    return false;
  if (listener && webContents === listener) return listening === true;
  if (bar && webContents === bar)
    return liveVoice === true || setupActive === true;
  return false;
}
module.exports = { canGrantMicrophone };
