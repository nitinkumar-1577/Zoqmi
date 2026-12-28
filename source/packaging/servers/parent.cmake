# Add the parent-watchdog source to the packaged local server.
set(OPENSKY_PARENT "${CMAKE_CURRENT_LIST_DIR}/parent.cpp")
cmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL target_sources
  ${OPENSKY_TARGET} PRIVATE "${OPENSKY_PARENT}")
