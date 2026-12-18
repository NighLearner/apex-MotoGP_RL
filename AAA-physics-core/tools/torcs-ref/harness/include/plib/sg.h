/*
 * Local stand-in for plib's <plib/sg.h> (plib is not installed and has no Homebrew formula).
 * Only what TORCS simuv2 + interfaces/car.h use. Each function follows plib 1.8.5 sg.h / sg.cxx
 * in behaviour: same argument order, same matrix layout, same float arithmetic, angles in degrees.
 * plib is LGPL v2+ (Steve Baker).
 */
#ifndef HARNESS_SG_H
#define HARNESS_SG_H

#include <math.h>
#include <string.h>

typedef float SGfloat;

#define SG_ZERO 0.0f
#define SG_ONE  1.0f
#define SG_180  180.0f
#define SG_PI   3.1415926535f

#define SG_DEGREES_TO_RADIANS (SG_PI / SG_180)
#define SG_RADIANS_TO_DEGREES (SG_180 / SG_PI)

#define SG_X 0
#define SG_Y 1
#define SG_Z 2
#define SG_W 3

typedef SGfloat sgVec2[2];
typedef SGfloat sgVec3[3];
typedef SGfloat sgVec4[4];
typedef SGfloat sgMat4[4][4];

/* float angle in degrees * float constant, then the C++ float overload of sin/cos, as in plib */
inline SGfloat sgSin(SGfloat s) { return (SGfloat) sin(s * SG_DEGREES_TO_RADIANS); }
inline SGfloat sgCos(SGfloat s) { return (SGfloat) cos(s * SG_DEGREES_TO_RADIANS); }

inline void sgCopyVec2(sgVec2 dst, const sgVec2 src) { dst[0] = src[0]; dst[1] = src[1]; }
inline void sgAddVec2(sgVec2 dst, const sgVec2 src) { dst[0] += src[0]; dst[1] += src[1]; }
inline void sgAddVec2(sgVec2 dst, const sgVec2 src1, const sgVec2 src2) { dst[0] = src1[0] + src2[0]; dst[1] = src1[1] + src2[1]; }
inline void sgSubVec2(sgVec2 dst, const sgVec2 src) { dst[0] -= src[0]; dst[1] -= src[1]; }
inline void sgSubVec2(sgVec2 dst, const sgVec2 src1, const sgVec2 src2) { dst[0] = src1[0] - src2[0]; dst[1] = src1[1] - src2[1]; }
inline void sgScaleVec2(sgVec2 dst, const SGfloat s) { dst[0] *= s; dst[1] *= s; }
inline void sgScaleVec2(sgVec2 dst, const sgVec2 src, const SGfloat s) { dst[0] = src[0] * s; dst[1] = src[1] * s; }
inline SGfloat sgScalarProductVec2(const sgVec2 a, const sgVec2 b) { return a[0] * b[0] + a[1] * b[1]; }
inline SGfloat sgLengthVec2(const sgVec2 src) { return (SGfloat) sqrt(sgScalarProductVec2(src, src)); }
inline void sgNormaliseVec2(sgVec2 dst) { sgScaleVec2(dst, SG_ONE / sgLengthVec2(dst)); }

inline SGfloat sgScalarProductVec3(const sgVec3 a, const sgVec3 b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

inline void sgCopyMat4(sgMat4 dst, const sgMat4 src) { memcpy(dst, src, sizeof(sgMat4)); }

inline void sgMakeCoordMat4(sgMat4 m, const SGfloat x, const SGfloat y, const SGfloat z,
			    const SGfloat h, const SGfloat p, const SGfloat r)
{
	SGfloat ch, sh, cp, sp, cr, sr, srsp, crsp, srcp;

	if (h == SG_ZERO) {
		ch = SG_ONE;
		sh = SG_ZERO;
	} else {
		sh = sgSin(h);
		ch = sgCos(h);
	}

	if (p == SG_ZERO) {
		cp = SG_ONE;
		sp = SG_ZERO;
	} else {
		sp = sgSin(p);
		cp = sgCos(p);
	}

	if (r == SG_ZERO) {
		cr = SG_ONE;
		sr = SG_ZERO;
		srsp = SG_ZERO;
		srcp = SG_ZERO;
		crsp = sp;
	} else {
		sr = sgSin(r);
		cr = sgCos(r);
		srsp = sr * sp;
		crsp = cr * sp;
		srcp = sr * cp;
	}

	m[0][0] = (SGfloat)( ch * cr - sh * srsp);
	m[1][0] = (SGfloat)(-sh * cp);
	m[2][0] = (SGfloat)( sr * ch + sh * crsp);
	m[3][0] = x;

	m[0][1] = (SGfloat)( cr * sh + srsp * ch);
	m[1][1] = (SGfloat)( ch * cp);
	m[2][1] = (SGfloat)( sr * sh - crsp * ch);
	m[3][1] = y;

	m[0][2] = (SGfloat)(-srcp);
	m[1][2] = (SGfloat)( sp);
	m[2][2] = (SGfloat)( cr * cp);
	m[3][2] = z;

	m[0][3] = SG_ZERO;
	m[1][3] = SG_ZERO;
	m[2][3] = SG_ZERO;
	m[3][3] = SG_ONE;
}

inline void sgMakeRotMat4(sgMat4 dst, const SGfloat h, const SGfloat p, const SGfloat r)
{
	sgMakeCoordMat4(dst, SG_ZERO, SG_ZERO, SG_ZERO, h, p, r);
}

inline void sgTransposeNegateMat4(sgMat4 dst, const sgMat4 src)
{
	dst[0][0] = src[0][0];
	dst[1][0] = src[0][1];
	dst[2][0] = src[0][2];
	dst[3][0] = -sgScalarProductVec3(src[3], src[0]);

	dst[0][1] = src[1][0];
	dst[1][1] = src[1][1];
	dst[2][1] = src[1][2];
	dst[3][1] = -sgScalarProductVec3(src[3], src[1]);

	dst[0][2] = src[2][0];
	dst[1][2] = src[2][1];
	dst[2][2] = src[2][2];
	dst[3][2] = -sgScalarProductVec3(src[3], src[2]);

	dst[0][3] = SG_ZERO;
	dst[1][3] = SG_ZERO;
	dst[2][3] = SG_ZERO;
	dst[3][3] = SG_ONE;
}

inline void sgTransposeNegateMat4(sgMat4 dst)
{
	sgMat4 src;
	sgCopyMat4(src, dst);
	sgTransposeNegateMat4(dst, src);
}

/* rotation part only (no translation) */
inline void sgXformVec3(sgVec3 dst, const sgVec3 src, const sgMat4 mat)
{
	SGfloat t0 = src[0];
	SGfloat t1 = src[1];
	SGfloat t2 = src[2];

	dst[0] = t0 * mat[0][0] + t1 * mat[1][0] + t2 * mat[2][0];
	dst[1] = t0 * mat[0][1] + t1 * mat[1][1] + t2 * mat[2][1];
	dst[2] = t0 * mat[0][2] + t1 * mat[1][2] + t2 * mat[2][2];
}

inline void sgXformVec3(sgVec3 dst, const sgMat4 mat) { sgXformVec3(dst, dst, mat); }

/* Only referenced by the car-to-car collision response, which never runs in the harness. */
inline void sgFullXformPnt3(sgVec3 dst, const sgVec3 src, const sgMat4 mat)
{
	SGfloat t0 = src[0];
	SGfloat t1 = src[1];
	SGfloat t2 = src[2];
	SGfloat w = t0 * mat[0][3] + t1 * mat[1][3] + t2 * mat[2][3] + mat[3][3];
	SGfloat s = SG_ONE / w;

	dst[0] = (t0 * mat[0][0] + t1 * mat[1][0] + t2 * mat[2][0] + mat[3][0]) * s;
	dst[1] = (t0 * mat[0][1] + t1 * mat[1][1] + t2 * mat[2][1] + mat[3][1]) * s;
	dst[2] = (t0 * mat[0][2] + t1 * mat[1][2] + t2 * mat[2][2] + mat[3][2]) * s;
}

inline void sgFullXformPnt3(sgVec3 dst, const sgMat4 mat) { sgFullXformPnt3(dst, dst, mat); }

#endif
