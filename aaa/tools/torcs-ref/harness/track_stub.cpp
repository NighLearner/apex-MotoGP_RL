/*
 * The flat test strip of SPEC.md. Replaces the track module and the RtTrack* functions of
 * libs/robottools/rttrack.cpp that simuv2 calls.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <tgf.h>
#include <track.h>
#include <car.h>
#include <robottools.h>

#include "harness.h"

static const char *surfaceName[3] = {"asphalt-e3-1", "curb-red-e3", "grass-e3"};
static tTrackSurface surface[3];
static tTrackSeg seg[3];
static tTrack track;

/* Same calls, defaults and conversions as getTrackSurface() in modules/track/track4.cpp. */
static void loadSurface(void *trackHandle, const char *material, tTrackSurface *curSurf)
{
	char path[256];

	curSurf->material = material;
	snprintf(path, sizeof(path), "%s/%s", TRK_SECT_SURFACES, material);
	if (GfParmGetNum(trackHandle, path, TRK_ATT_FRICTION, (char*)NULL, -1.0f) < 0.0f) {
		fprintf(stderr, "surface %s has no friction entry in the track file\n", material);
		exit(1);
	}
	curSurf->kFriction = GfParmGetNum(trackHandle, path, TRK_ATT_FRICTION, (char*)NULL, 0.8f);
	curSurf->kRollRes = GfParmGetNum(trackHandle, path, TRK_ATT_ROLLRES, (char*)NULL, 0.001f);
	curSurf->kRoughness = GfParmGetNum(trackHandle, path, TRK_ATT_ROUGHT, (char*)NULL, 0.0f) / 2.0f;
	curSurf->kRoughWaveLen = 2.0 * PI / GfParmGetNum(trackHandle, path, TRK_ATT_ROUGHTWL, (char*)NULL, 1.0f);
	curSurf->kDammage = GfParmGetNum(trackHandle, path, TRK_ATT_DAMMAGE, (char*)NULL, 10.0f);
	curSurf->kRebound = GfParmGetNum(trackHandle, path, TRK_ATT_REBOUND, (char*)NULL, 0.5f);
}

tTrack *StripInit(const char *trackXml)
{
	void *h = GfParmReadFile(trackXml, GFPARM_RMODE_STD);
	if (!h) {
		fprintf(stderr, "cannot read %s\n", trackXml);
		exit(1);
	}

	memset(seg, 0, sizeof(seg));
	memset(&track, 0, sizeof(track));
	for (int i = 0; i < 3; i++) {
		loadSurface(h, surfaceName[i], &surface[i]);
		seg[i].name = surfaceName[i];
		seg[i].id = i;
		seg[i].type = TR_STR;
		seg[i].type2 = TR_MAIN;
		seg[i].style = TR_PLAN;
		seg[i].width = seg[i].startWidth = seg[i].endWidth = (tdble)(2.0 * STRIP_HALF_WIDTH);
		seg[i].surface = &surface[i];
		/* No side segments and no barriers. next/prev point at the segment itself so the
		   wall search in SimCarCollideInit ends at once without finding a wall. */
		seg[i].next = seg[i].prev = &seg[i];
	}

	track.name = "strip";
	track.seg = &seg[0];
	track.nseg = 1;
	track.width = seg[0].width;
	track.surfaces = &surface[0];
	return &track;
}

tTrackSeg *StripMainSeg(void) { return &seg[0]; }
tTrackSurface *StripSurface(int i) { return &surface[i]; }

/* X and Y stay in the caller's precision (float or double) until the final store into the
   float fields; the surface is chosen from |Y| in double. */
template <typename T>
static void global2Local(T X, T Y, tTrkLocPos *p, int type)
{
	p->type = type;
	p->toStart = (tdble)X;
	p->toMiddle = (tdble)Y;
	p->toRight = (tdble)(Y + STRIP_HALF_WIDTH);
	p->toLeft = (tdble)(STRIP_HALF_WIDTH - Y);

	if (type == TR_LPOS_SEGMENT) {
		double ay = fabs((double)Y);
		p->seg = (ay <= STRIP_ROAD_EDGE) ? &seg[0] : (ay <= STRIP_KERB_EDGE) ? &seg[1] : &seg[2];
	} else {
		/* TR_LPOS_MAIN and TR_LPOS_TRACK always answer with the main (road) segment in TORCS */
		p->seg = &seg[0];
	}
}

void RtTrackGlobal2Local(tTrackSeg * /*segment*/, tdble X, tdble Y, tTrkLocPos *p, int type)
{
	global2Local<tdble>(X, Y, p, type);
}

void RtTrackGlobal2LocalD(tTrackSeg * /*segment*/, double X, double Y, tTrkLocPos *p, int type)
{
	global2Local<double>(X, Y, p, type);
}

void RtTrackLocal2Global(tTrkLocPos *p, tdble *X, tdble *Y, int flag)
{
	*X = p->toStart;
	if (flag == TR_TOMIDDLE) {
		*Y = p->toMiddle;
	} else if (flag == TR_TOLEFT) {
		*Y = (tdble)(STRIP_HALF_WIDTH - p->toLeft);
	} else {
		*Y = (tdble)(p->toRight - STRIP_HALF_WIDTH);
	}
}

tdble RtTrackHeightL(tTrkLocPos * /*p*/) { return 0.0f; }

tdble RtTrackHeightG(tTrackSeg * /*seg*/, tdble /*X*/, tdble /*Y*/) { return 0.0f; }

void RtTrackSurfaceNormalL(tTrkLocPos * /*p*/, t3Dd *norm)
{
	norm->x = 0.0f;
	norm->y = 0.0f;
	norm->z = 1.0f;
}

tdble RtTrackSideTgAngleL(tTrkLocPos * /*p*/) { return 0.0f; }

/* No neighbour: wheel.cpp then never blends two surfaces under one tyre. */
tTrackSeg *RtTrackGetSideNeighbourSeg(tTrackSeg * /*main*/, tTrackSeg * /*current*/, int /*tr_side*/)
{
	return NULL;
}
