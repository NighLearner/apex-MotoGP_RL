/*
 * Native side of lockstep.mjs: the same run as harness/harness.cpp, but writes the car's
 * internal state after SimConfig and after every step as raw doubles (see fields.mjs).
 *
 *   dump <car.xml> <track.xml> <scenario.txt> <out.bin> [height 0.2] [skill 3] [tireFactor 0]
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vector>

#include "sim.h"
#include "harness.h"

static const double DT = RCM_MAX_DT_SIMU;

struct Line { long endStep; float steer, accel, brake, clutch; int gear; };

static void put(FILE *f, double v) { fwrite(&v, sizeof(double), 1, f); }

static void dumpState(FILE *f, tCar *car)
{
#define P(expr) put(f, (double)(car->expr));
#include "state.inc"
#undef P
}

static void dumpConfig(FILE *f, tCar *car)
{
#define P(expr) put(f, (double)(car->expr));
#include "config.inc"
#undef P
}

int main(int argc, char **argv)
{
	if (argc < 5) return 2;
	const float height = argc > 5 ? (float)atof(argv[5]) : 0.2f;
	const int skill = argc > 6 ? atoi(argv[6]) : 3;
	const float tireFactor = argc > 7 ? (float)atof(argv[7]) : 0.0f;
	double y0 = 0;
	std::vector<Line> lines;
	FILE *sc = fopen(argv[3], "r");
	if (!sc) { perror(argv[3]); return 1; }
	char buf[512];
	while (fgets(buf, sizeof(buf), sc)) {
		char *s = buf;
		while (*s == ' ' || *s == '\t') s++;
		if (*s == '#' || *s == '\n' || *s == '\r' || *s == 0) continue;
		if (strncmp(s, "start", 5) == 0) { y0 = atof(s + 5); continue; }
		double tEnd, steer, accel, brake, clutch; int gear;
		if (sscanf(s, "%lf %lf %lf %lf %lf %d", &tEnd, &steer, &accel, &brake, &clutch, &gear) != 6) return 1;
		Line l = { lround(tEnd / DT), (float)steer, (float)accel, (float)brake, (float)clutch, gear };
		lines.push_back(l);
	}
	fclose(sc);

	void *carHandle = GfParmReadFile(argv[1], GFPARM_RMODE_STD);
	tTrack *track = StripInit(argv[2]);

	tCarElt *carElt = (tCarElt *)calloc(1, sizeof(tCarElt));
	tCarElt *carList[1] = {carElt};
	tSituation s;
	memset(&s, 0, sizeof(s));
	s._ncars = 1;
	s.cars = carList;
	s._maxDammage = 10000;
	s._raceState = RM_RACE_RUNNING;
	s.deltaTime = DT;
	tRmInfo *rmInfo = (tRmInfo *)calloc(1, sizeof(tRmInfo));
	rmInfo->s = &s;
	rmInfo->track = track;

	carElt->index = 0;
	carElt->_skillLevel = skill;
	carElt->_carHandle = carHandle;

	SimInit(1, track, 1.0f, 1.0f, tireFactor);

	carElt->_speed_x = 0;
	carElt->_trkPos.seg = StripMainSeg();
	carElt->_trkPos.toRight = (tdble)(y0 + STRIP_HALF_WIDTH);
	carElt->_trkPos.toStart = 0;
	RtTrackLocal2Global(&(carElt->_trkPos), &(carElt->_pos_X), &(carElt->_pos_Y), TR_TORIGHT);
	carElt->_yaw = carElt->_trkPos.seg->angle[TR_ZS];
	carElt->_pos_Z = RtTrackHeightL(&(carElt->_trkPos)) + height;
	NORM0_2PI(carElt->_yaw);

	SimConfig(carElt, rmInfo);
	tCar *car = &SimCarTable[0];

	FILE *out = fopen(argv[4], "wb");
	if (!out) { perror(argv[4]); return 1; }
	dumpConfig(out, car);
	dumpState(out, car);

	const long nSteps = lines.back().endStep;
	size_t li = 0;
	for (long k = 1; k <= nSteps; k++) {
		while (k > lines[li].endStep) li++;
		const Line &l = lines[li];
		carElt->ctrl.steer = l.steer;
		carElt->ctrl.accelCmd = l.accel;
		carElt->ctrl.brakeCmd = l.brake;
		carElt->ctrl.clutchCmd = l.clutch;
		carElt->ctrl.gear = l.gear;
		s.currentTime += DT;
		SimUpdate(&s, DT, -1);
		dumpState(out, car);
		if (carElt->_state & RM_CAR_STATE_NO_SIMU) break;
	}
	fclose(out);
	return 0;
}
