/*
 * Compiles upstream simuv2/collide.cpp as it is, with one substitution: the wall check
 * SimCarCollideXYScene is renamed out of the way and replaced by an empty function, because the
 * test strip has no walls (SPEC.md). SimCarCollideZ (chassis against ground) and
 * SimCarCollideCars (runs, finds nothing through the SOLID stand-ins) are the original code.
 */
#define SimCarCollideXYScene SimCarCollideXYScene_upstream
#include "collide.cpp"
#undef SimCarCollideXYScene

void SimCarCollideXYScene(tCar * /*car*/)
{
}
