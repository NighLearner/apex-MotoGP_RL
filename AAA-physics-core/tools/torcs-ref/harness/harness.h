#ifndef HARNESS_H
#define HARNESS_H

#include <tgf.h>
#include <track.h>

/* parmlog.cpp */
void ParmLogEnable(bool on);
int ParmLogWrite(const char *file);
tdble HarnessGfParmGetNum(void *handle, const char *path, const char *key, const char *unit, tdble deflt);
const char *HarnessGfParmGetStr(void *handle, const char *path, const char *key, const char *deflt);

/* track_stub.cpp */
#define STRIP_HALF_WIDTH 50.0
#define STRIP_ROAD_EDGE  6.5
#define STRIP_KERB_EDGE  7.8

tTrack *StripInit(const char *trackXml);
tTrackSeg *StripMainSeg(void);
tTrackSurface *StripSurface(int i); /* 0 asphalt, 1 kerb, 2 grass */

#endif
