/* params.cpp links against one function of tgf.cpp, used only when writing parameter files. */
#include <tgf.h>

int GfCreateDirForFile(const char * /*filenameandpath*/)
{
	return GF_DIR_CREATION_FAILED;
}
