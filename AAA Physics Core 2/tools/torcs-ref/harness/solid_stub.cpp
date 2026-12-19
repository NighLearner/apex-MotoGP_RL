/*
 * No-op stand-ins for the SOLID 2.0 calls made by simuv2/collide.cpp. With one car and no walls
 * there is nothing to collide with: dtTest() reports no contact and no response callback runs.
 */
#include <SOLID/solid.h>

static int dummyShape;

extern "C" {

DtShapeRef dtBox(DtScalar, DtScalar, DtScalar) { return &dummyShape; }
DtShapeRef dtNewComplexShape() { return &dummyShape; }
void dtEndComplexShape() {}
void dtBegin(DtPolyType) {}
void dtEnd() {}
void dtVertex(DtScalar, DtScalar, DtScalar) {}
void dtDeleteShape(DtShapeRef) {}
void dtCreateObject(DtObjectRef, DtShapeRef) {}
void dtDeleteObject(DtObjectRef) {}
void dtSelectObject(DtObjectRef) {}
void dtLoadIdentity() {}
void dtMultMatrixf(const float *) {}
void dtSetDefaultResponse(DtResponse, DtResponseType, void *) {}
void dtClearDefaultResponse() {}
void dtSetObjectResponse(DtObjectRef, DtResponse, DtResponseType, void *) {}
void dtClearObjectResponse(DtObjectRef) {}
DtCount dtTest() { return 0; }
void dtProceed() {}
void dtDisableCaching() {}
void dtSetTolerance(DtScalar) {}

}
