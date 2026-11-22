/*
 * Force-included (-include) in front of every simuv2 source file. It renames the two parameter
 * getters so each call the physics makes goes through the logging wrappers in parmlog.cpp, which
 * then call TORCS's real GfParmGetNum / GfParmGetStr (params.cpp, compiled without this header).
 */
#ifndef HARNESS_PARMLOG_H
#define HARNESS_PARMLOG_H

#define GfParmGetNum HarnessGfParmGetNum
#define GfParmGetStr HarnessGfParmGetStr

#endif
