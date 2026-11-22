#include <stdio.h>
#include <string>
#include <vector>

#include <tgf.h>

#include "harness.h"

struct ParmCall {
	std::string path, key;
	bool hasUnit, isStr, hasDefault;
	std::string unit, strDefault, strValue;
	tdble numDefault, numValue;
};

static std::vector<ParmCall> calls;
static bool logging = false;

void ParmLogEnable(bool on) { logging = on; }

tdble HarnessGfParmGetNum(void *handle, const char *path, const char *key, const char *unit, tdble deflt)
{
	tdble v = GfParmGetNum(handle, path, key, unit, deflt);
	if (logging) {
		ParmCall c;
		c.path = path;
		c.key = key;
		c.hasUnit = unit != NULL;
		if (unit) c.unit = unit;
		c.isStr = false;
		c.hasDefault = true;
		c.numDefault = deflt;
		c.numValue = v;
		calls.push_back(c);
	}
	return v;
}

const char *HarnessGfParmGetStr(void *handle, const char *path, const char *key, const char *deflt)
{
	const char *v = GfParmGetStr(handle, path, key, deflt);
	if (logging) {
		ParmCall c;
		c.path = path;
		c.key = key;
		c.hasUnit = false;
		c.isStr = true;
		c.hasDefault = deflt != NULL;
		if (deflt) c.strDefault = deflt;
		c.strValue = v ? v : "";
		c.numDefault = c.numValue = 0;
		calls.push_back(c);
	}
	return v;
}

static void jsonStr(FILE *f, const std::string &s)
{
	fputc('"', f);
	for (size_t i = 0; i < s.size(); i++) {
		if (s[i] == '"' || s[i] == '\\') fputc('\\', f);
		fputc(s[i], f);
	}
	fputc('"', f);
}

int ParmLogWrite(const char *file)
{
	FILE *f = fopen(file, "w");
	if (!f) {
		perror(file);
		return -1;
	}
	fprintf(f, "[\n");
	for (size_t i = 0; i < calls.size(); i++) {
		const ParmCall &c = calls[i];
		fprintf(f, "  {\"path\": ");
		jsonStr(f, c.path);
		fprintf(f, ", \"key\": ");
		jsonStr(f, c.key);
		fprintf(f, ", \"unit\": ");
		if (c.hasUnit) jsonStr(f, c.unit); else fprintf(f, "null");
		fprintf(f, ", \"default\": ");
		if (c.isStr) {
			if (c.hasDefault) jsonStr(f, c.strDefault); else fprintf(f, "null");
		} else {
			// %.9g prints a 32-bit float so that it reads back to the same float
			fprintf(f, "%.9g", (double)c.numDefault);
		}
		fprintf(f, ", \"value\": ");
		if (c.isStr) jsonStr(f, c.strValue); else fprintf(f, "%.9g", (double)c.numValue);
		fprintf(f, "}%s\n", i + 1 < calls.size() ? "," : "");
	}
	fprintf(f, "]\n");
	fclose(f);
	return (int)calls.size();
}
