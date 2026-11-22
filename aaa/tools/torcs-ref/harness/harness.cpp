/*
 * Runs TORCS simuv2 for one car on the flat test strip, driven by a scenario file (SPEC.md).
 *
 *   harness <car.xml> <track.xml> <scenario.txt> <out.csv> [params.json] [rowEvery] [telemetryStep]
 *
 * rowEvery (default 10) = write a CSV row every N steps. telemetryStep = print simuv2's own
 * telemetry block (SimTelemetryOut) for that one step; both are for chasing a difference.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vector>

#include "sim.h"
#include "harness.h"

/* Everything the harness decides for the race engine is here (see NOTES-native.md). */
static const double DT = RCM_MAX_DT_SIMU;	/* 0.002 s */
static const tdble HEIGHT_INIT = 0.2f;		/* "initial height" of every shipped race manager file */
static const int SKILL_LEVEL = 3;		/* pro: simSkidFactor 0, simDammageFactor 1 */
static const tdble FUEL_FACTOR = 1.0f;
static const tdble DAMAGE_FACTOR = 1.0f;
static const tdble TIRE_FACTOR = 0.0f;		/* tyre temperature / wear model off */
static const int MAX_DAMMAGE = 10000;		/* race engine default */

struct Line {
	long endStep;
	float steer, accel, brake, clutch;
	int gear;
};

static bool readScenario(const char *file, double *y0, std::vector<Line> *lines)
{
	FILE *f = fopen(file, "r");
	if (!f) {
		perror(file);
		return false;
	}
	char buf[512];
	bool haveStart = false;
	while (fgets(buf, sizeof(buf), f)) {
		char *s = buf;
		while (*s == ' ' || *s == '\t') s++;
		if (*s == '#' || *s == '\n' || *s == '\r' || *s == 0) continue;
		if (strncmp(s, "start", 5) == 0) {
			*y0 = atof(s + 5);
			haveStart = true;
			continue;
		}
		double tEnd, steer, accel, brake, clutch;
		int gear;
		if (sscanf(s, "%lf %lf %lf %lf %lf %d", &tEnd, &steer, &accel, &brake, &clutch, &gear) != 6) {
			fprintf(stderr, "%s: bad line: %s", file, buf);
			fclose(f);
			return false;
		}
		Line l;
		l.endStep = lround(tEnd / DT);
		l.steer = (float)steer;
		l.accel = (float)accel;
		l.brake = (float)brake;
		l.clutch = (float)clutch;
		l.gear = gear;
		lines->push_back(l);
	}
	fclose(f);
	if (!haveStart || lines->empty()) {
		fprintf(stderr, "%s: needs a start line and at least one control line\n", file);
		return false;
	}
	return true;
}

int main(int argc, char **argv)
{
	if (argc < 5) {
		fprintf(stderr, "usage: %s <car.xml> <track.xml> <scenario.txt> <out.csv> [params.json] [rowEvery] [telemetryStep]\n", argv[0]);
		return 2;
	}
	const char *paramsJson = argc > 5 && argv[5][0] ? argv[5] : NULL;
	const long rowEvery = argc > 6 ? atol(argv[6]) : 10;
	const long telemetryStep = argc > 7 ? atol(argv[7]) : -1;

	double y0 = 0;
	std::vector<Line> lines;
	if (!readScenario(argv[3], &y0, &lines)) return 1;

	void *carHandle = GfParmReadFile(argv[1], GFPARM_RMODE_STD);
	if (!carHandle) {
		fprintf(stderr, "cannot read %s\n", argv[1]);
		return 1;
	}
	tTrack *track = StripInit(argv[2]);

	/* The parts of ReInitCars / initStartingGrid (raceinit.cpp) that reach the physics. */
	tCarElt *carElt = (tCarElt *)calloc(1, sizeof(tCarElt));
	tCarElt *carList[1] = {carElt};
	tSituation s;
	memset(&s, 0, sizeof(s));
	s._ncars = 1;
	s.cars = carList;
	s._maxDammage = MAX_DAMMAGE;
	s._raceState = RM_RACE_RUNNING;
	s.deltaTime = DT;
	tRmInfo *rmInfo = (tRmInfo *)calloc(1, sizeof(tRmInfo));
	rmInfo->s = &s;
	rmInfo->track = track;

	carElt->index = 0;
	strncpy(carElt->_name, "harness", MAX_NAME_LEN - 1);
	carElt->_skillLevel = SKILL_LEVEL;
	carElt->_carHandle = carHandle;

	SimInit(1, track, FUEL_FACTOR, DAMAGE_FACTOR, TIRE_FACTOR);

	carElt->_speed_x = 0;
	carElt->_trkPos.seg = StripMainSeg();
	carElt->_trkPos.type = TR_LPOS_MAIN;
	carElt->_trkPos.toStart = 0;
	carElt->_trkPos.toMiddle = (tdble)y0;
	carElt->_trkPos.toRight = (tdble)(y0 + STRIP_HALF_WIDTH);
	carElt->_trkPos.toLeft = (tdble)(STRIP_HALF_WIDTH - y0);
	/* TORCS converts from toRight; on the strip toMiddle is Y itself, so Y is exactly (float)y0 */
	RtTrackLocal2Global(&(carElt->_trkPos), &(carElt->_pos_X), &(carElt->_pos_Y), TR_TOMIDDLE);
	carElt->_yaw = carElt->_trkPos.seg->angle[TR_ZS];
	carElt->_pos_Z = RtTrackHeightL(&(carElt->_trkPos)) + HEIGHT_INIT;
	NORM0_2PI(carElt->_yaw);

	ParmLogEnable(true);
	SimConfig(carElt, rmInfo);
	ParmLogEnable(false);

	tCar *car = &SimCarTable[0];

	if (paramsJson) {
		int n = ParmLogWrite(paramsJson);
		if (n < 0) return 1;
		printf("params: %d calls -> %s\n", n, paramsJson);
	}

	printf("start: X=%.9g Y=%.9g Z=%.9g yaw=%.9g fuel=%.9g tank=%.9g mass=%.9g statGC=(%.9g, %.9g, %.9g)\n",
		car->DynGCg.pos.x, car->DynGCg.pos.y, car->DynGCg.pos.z, car->DynGCg.pos.az,
		car->fuel, car->tank, car->mass, car->statGC.x, car->statGC.y, car->statGC.z);
	for (int i = 0; i < 3; i++) {
		tTrackSurface *sf = StripSurface(i);
		printf("surface %-12s kFriction=%.9g kRollRes=%.9g kRoughness=%.9g kRoughWaveLen=%.9g kDammage=%.9g kRebound=%.9g\n",
			sf->material, sf->kFriction, sf->kRollRes, sf->kRoughness, sf->kRoughWaveLen, sf->kDammage, sf->kRebound);
	}

	FILE *out = fopen(argv[4], "w");
	if (!out) {
		perror(argv[4]);
		return 1;
	}
	fprintf(out, "t,X,Y,Z,roll,pitch,yaw,vx,vy,vz,yawRate,rpm,gear,w0,w1,w2,w3,fz0,fz1,fz2,fz3\n");

	const long nSteps = lines.back().endStep;
	size_t li = 0;
	double maxVx = 0;
	for (long k = 1; k <= nSteps; k++) {
		/* step k covers ((k-1)*DT, k*DT]; a line's controls apply up to and including its end step */
		while (k > lines[li].endStep) li++;
		const Line &l = lines[li];
		carElt->ctrl.steer = l.steer;
		carElt->ctrl.accelCmd = l.accel;
		carElt->ctrl.brakeCmd = l.brake;
		carElt->ctrl.clutchCmd = l.clutch;
		carElt->ctrl.gear = l.gear;

		s.currentTime += DT;
		SimUpdate(&s, DT, k == telemetryStep ? 0 : -1);

		double v[20] = {
			car->DynGCg.pos.x, car->DynGCg.pos.y, car->DynGCg.pos.z,
			car->DynGCg.pos.ax, car->DynGCg.pos.ay, car->DynGCg.pos.az,
			car->DynGC.vel.x, car->DynGC.vel.y, car->DynGC.vel.z, car->DynGC.vel.az,
			RADS2RPM(car->engine.rads), (double)car->transmission.gearbox.gear,
			car->wheel[0].spinVel, car->wheel[1].spinVel, car->wheel[2].spinVel, car->wheel[3].spinVel,
			car->wheel[0].forces.z, car->wheel[1].forces.z, car->wheel[2].forces.z, car->wheel[3].forces.z
		};
		for (int i = 0; i < 20; i++) {
			if (!isfinite(v[i])) {
				fprintf(stderr, "%s: value %d is not finite at step %ld (t=%.3f)\n", argv[3], i, k, k * DT);
				return 1;
			}
		}
		if (v[6] > maxVx) maxVx = v[6];
		if (carElt->_state & RM_CAR_STATE_NO_SIMU) {
			fprintf(stderr, "%s: car removed from the simulation at step %ld (state 0x%x)\n", argv[3], k, carElt->_state);
			return 1;
		}

		if (k % rowEvery == 0) {
			fprintf(out, "%.6f", k * DT);
			for (int i = 0; i < 20; i++) {
				fprintf(out, ",%.6f", v[i]);
			}
			fputc('\n', out);
		}
	}
	fclose(out);

	printf("end: steps=%ld t=%.3f X=%.3f Y=%.3f maxVx=%.3f m/s (%.1f km/h) fuel=%.4f dammage=%d collision=0x%x\n",
		nSteps, nSteps * DT, car->DynGCg.pos.x, car->DynGCg.pos.y, maxVx, maxVx * 3.6,
		car->fuel, car->dammage, carElt->priv.collision);

	SimShutdown();
	return 0;
}
