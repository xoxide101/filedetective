# FileCraft extension list

This list is made from `js/types.js`. Every extension with **Bytes**, **Text** or **Alias** has a made test file in `js/testfiles.js` (the same file the Extension list makes). The checker runs the detector on that file and ticks the entry off only when the detector finds the right type, agrees with the file name, and does not guess. Every **Name only** row also has a small sample file in `js/testfiles.js`; the detector must still say "Name only" for it.

Run `node tools/check-types.js` in `apps/filecraft` to check again and rewrite this file. `npm test` runs it too.

| Count | Number |
| --- | ---: |
| Extensions in the list | 682 |
| Checked with a test file | 610 |
| Checked: from bytes | 322 |
| Checked: from text | 195 |
| Checked: alias of a checked type | 93 |
| Name only (no byte test yet) | 72 |
| Failing | 0 |

- **Bytes**: the detector finds this type from a byte signature or file structure.
- **Text**: the detector finds this type from readable text.
- **Alias**: another file extension for a type in `alias_of`. The test file uses the same bytes.
- **Name only (unsupported)**: FileCraft has no byte test for it. The guess comes from the name alone and says "Name only". The **Sample** button makes a small sample file; it stays **Name only**.
- **Preview** and **Convert** show what FileCraft offers for that type. Every file can also be saved with the right name and as Base64.
- **Apps that open it** come from the public gist “Interactive Guide to File Extensions: Descriptions & Tools” by madhurimarawat (https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536), with our own picks for the 14 unsupported types and the 7 names added from the GeeksforGeeks page “File Formats with Types and Extensions” (https://www.geeksforgeeks.org/techtips/list-of-file-formats/). An alias name uses the apps of its type.

## Unsupported (name only) — 72

These extensions have no byte test yet. FileCraft knows the name only and marks them **Name only**. In the app, press **Unsupported** in the Extension list to see this list, with the same app and next step for each row. Each row has a **Sample** button that makes a small sample file; it stays **Name only**.

| Extension | Type | Apps that open it | Next step |
| --- | --- | --- | --- |
| `.dib` | Device-independent bitmap (DIB) | Windows Paint, GIMP | A DIB is the BMP body with no "BM" file header. Get a real .dib and check the header size at byte 0. |
| `.clip` | Clip Studio Paint artwork | Clip Studio Paint | Get a real .clip file and look for a fixed start block. |
| `.aseprite` | Aseprite project | Aseprite | Get a real .aseprite file and look for a fixed start block. |
| `.one` | Microsoft OneNote section (ONE) | Microsoft OneNote | Get a real .one file from OneNote and look for a fixed start block. |
| `.ai` | Adobe Illustrator artwork | Adobe Illustrator, Inkscape, Affinity Designer | Save a real .ai file and check whether a PDF or EPS signature inside can pick this row. |
| `.indd` | Adobe InDesign document | Adobe InDesign | Get a real .indd file and look for a fixed start block. |
| `.cdr` | CorelDRAW drawing | CorelDRAW, Inkscape | Get a real .cdr file and check for a RIFF header with a CDR type block. |
| `.qxd` | QuarkXPress document | QuarkXPress | Get a real .qxd file and look for a fixed start block. |
| `.sla` | Scribus document | Scribus | Scribus files are XML with a <SCRIBUSUTF8NEW> root; a text check could pick this row. |
| `.vsdx` | Visio drawing (VSDX) | Microsoft Visio, diagrams.net | Try a ZIP entry check with a .vsdx name (for example visio/document.xml). |
| `.drawio` | diagrams.net diagram | diagrams.net (draw.io) | Get a real .drawio file and check for a ZIP or XML start. |
| `.mpp` | Microsoft Project plan | Microsoft Project, ProjectLibre | Get a real .mpp file and look for a fixed start block. |
| `.kfx` | Kindle KFX ebook | Kindle app (Amazon) | Get a real .kfx file from the Kindle app or Calibre, then look for a fixed marker at the start. |
| `.dtb` | DAISY Digital Talking Book (DTB) | DAISY players, Thorium Reader | DTB packages are ZIP archives with an .opf file; try a ZIP entry check with a .dtb name. |
| `.br` | Brotli stream | Brotli tool (brotli), PeaZip | A raw Brotli stream has no header. Try a file made by the brotli tool; it may stay name only. |
| `.ace` | ACE archive | WinRAR, unace | Get a real .ace archive and look for a fixed header at the start. |
| `.alz` | ALZip archive | ALZip, Bandizip | Get a real .alz archive from ALZip and look for a fixed start block. |
| `.lz` | Lzip archive | lzip | Make a file with the lzip tool and check the first bytes for a fixed signature. |
| `.lzo` | LZO compressed file | lzop | Make a file with lzop and check the first bytes for a fixed header. |
| `.pea` | PeaZip archive | PeaZip | Get a real .pea archive from PeaZip and look for a fixed start block. |
| `.par` | Parity archive (PAR) | QuickPar, MultiPar | Get a real .par file from QuickPar and compare its start with the .par2 check. |
| `.pkg` | macOS installer package | macOS Installer, pkgutil | Try the xar! check with a .pkg name: flat packages are XAR archives. |
| `.vpk` | Valve pak archive | Valve games, GCFScape | Valve VPK files start with the bytes 0x55AA1234; get a real .vpk and check. |
| `.wad` | Doom or Quake WAD archive | Doom engine, Slade | Doom WADs start with IWAD or PWAD; Quake WADs start with WAD2 or WAD3. Check a real file. |
| `.adm` | Audio Definition Model (ADM) | ffmpeg, Dolby tools, VS Code | ADM files are XML with an ebuCoreMain root; a text check could pick this row. |
| `.mxl` | Compressed MusicXML (MXL) | MuseScore, Finale, Sibelius | Try a ZIP entry check with an .mxl name (META-INF/container.xml and a score XML file). |
| `.musx` | Finale notation (MUSX) | Finale | Get a real .musx file and look for a fixed start block. |
| `.aup3` | Audacity project (AUP3) | Audacity | Try the SQLite check with a .aup3 name; AUP3 files are SQLite databases. |
| `.als` | Ableton Live set | Ableton Live | Try the gzip check with the .als name; Live sets are gzip data. |
| `.flp` | FL Studio project | FL Studio | Get a real .flp project and look for a fixed start block. |
| `.ptx` | Pro Tools session | Pro Tools | Get a real .ptx session and look for a fixed start block. |
| `.rpp` | REAPER project | REAPER | Get a real .rpp file; a text check for the RPP header could pick this row. |
| `.fla` | Adobe Animate project (FLA) | Adobe Animate, Ruffle | Try a ZIP entry check with a .fla name (DOMDocument.xml in newer files). |
| `.dv` | DV video | VLC, ffmpeg, Premiere Pro | DV files start with a DIF block (1F 07 00); get a real .dv file and check. |
| `.braw` | Blackmagic RAW video | DaVinci Resolve | Get a real .braw file from a Blackmagic camera and look for a fixed start block. |
| `.bik` | Bink video | Bink Video player, game tools | Get a real .bik file and look for a fixed header (BK2 is the newer Bink version). |
| `.aaf` | AAF edit interchange file | Avid Media Composer, DaVinci Resolve | Get a real .aaf file and look for a fixed start block. |
| `.skp` | SketchUp model | SketchUp (Trimble) | Get .skp files from two SketchUp versions and compare the first bytes. |
| `.max` | 3ds Max scene | Autodesk 3ds Max | Get a real .max file from 3ds Max and look for a fixed start block. |
| `.c4d` | Cinema 4D scene | Maxon Cinema 4D | Get a real .c4d file from Cinema 4D and look for a fixed start block. |
| `.3dm` | Rhino 3D model | Rhinoceros, Blender | Rhino files start with the text 3D Geometry File Format; get a real .3dm and add a check. |
| `.3dxml` | CATIA 3DXML model | CATIA, 3DEXPERIENCE | Try a ZIP entry check with a .3dxml name. |
| `.brep` | Open CASCADE shape (BREP) | FreeCAD, OpenCascade | Get a real .brep file; a text check for DBRep_DrawableShape could pick this row. |
| `.amf` | Additive Manufacturing Format (AMF) | Ultimaker Cura, Microsoft 3D Builder | Get a real .amf file; an AMF XML root check could pick this row. |
| `.fcstd` | FreeCAD document | FreeCAD | Try a ZIP entry check with a .fcstd name (Document.xml). |
| `.catpart` | CATIA V5 part | CATIA | Get a real .CATPart file and check the first bytes for a fixed header. |
| `.dgn` | MicroStation design | MicroStation, ODA Viewer | Get a real .dgn file and look for a fixed start block. |
| `.dwf` | Autodesk Design Web Format (DWF) | Autodesk Viewer, AutoCAD, Revit | Try a ZIP entry check with a .dwf name. |
| `.abc` | Alembic 3D scene | Maya, Blender, Houdini | Get a real .abc file; the Ogawa text or an HDF5 check could pick this row. |
| `.uasset` | Unreal Engine asset | Unreal Engine | Get a real .uasset file and look for a fixed start block (it changed between engine versions). |
| `.pfm` | Type 1 font metrics | FontForge, Windows apps with Type 1 fonts | Make a .pfm with a Type 1 font package and compare its header with the .pfb of the same font. |
| `.com` | DOS program (COM) | DOSBox (DOS emulator) | A COM program is plain code, so the first bytes can be anything. A safe byte check may not exist. |
| `.rom` | Firmware ROM | A device or console emulator (for example MAME) | Each device has its own ROM layout. Needs samples from a known device; a safe byte check may not exist. |
| `.mui` | Windows multi-language resource (MUI) | Windows | Get a real .mui file from C:\Windows\System32 and check whether it is a PE resource file (MZ header). |
| `.gadget` | Windows Sidebar gadget | Windows Sidebar (legacy) | Try a ZIP entry check with a .gadget name (gadget.xml). |
| `.msc` | Microsoft Management Console console (MSC) | Windows Management Console (mmc.exe) | Get a real .msc file; newer ones are XML with an <MMC_ConsoleFile> root and could be a text check. |
| `.vxd` | Windows virtual device driver (VXD) | Windows 9x | Get a real .vxd file and check for an LE or PE header. |
| `.nls` | Windows language support data (NLS) | Windows | Get a real .nls file from C:\Windows\System32 and look for a fixed start block. |
| `.etl` | Windows trace log (ETL) | Windows Performance Analyzer, tracerpt | Get a real .etl trace and look for a fixed start block. |
| `.cat` | Windows security catalog (CAT) | Windows, signtool | Catalog files are PKCS#7 data; get a real .cat and check the start bytes (30 82). |
| `.mif` | MapInfo Interchange (MIF) | MapInfo Pro, QGIS, GDAL | MIF text starts with a Version nnn line; a text check could pick this row. |
| `.esp` | Bethesda plugin (ESP) | Bethesda games, xEdit | Get a real .esp file and check the first 4 letters (the game record header). |
| `.esm` | Bethesda master file (ESM) | Bethesda games, xEdit | Get a real .esm file and check the first 4 letters (the game record header). |
| `.hdf` | HDF4 data | HDFView, MATLAB, Python | Get a real .hdf (HDF4) file and check the start bytes 0E 03 13 01. |
| `.mxd` | ArcGIS map project (MXD) | ArcGIS | Get a real .mxd file and look for a fixed start block. |
| `.kdb` | KeePass 1.x database | KeePass 1.x, KeePassXC | Get a real .kdb file and compare its start with the .kdbx check. |
| `.img` | Disk image | 7-Zip, balenaEtcher, Win32 Disk Imager | Many formats use this name. Get real files first; add a check only for one with a fixed start. |
| `.raw` | RAW disk or data image | 7-Zip, WinHex, camera RAW apps | This name is used for disk images and camera data. Add a check only for one format with a fixed start. |
| `.ima` | Floppy or disk image | WinImage, 7-Zip, DOSBox | Get a real floppy image and check for a FAT boot sector or a common floppy size (720 KB or 1.44 MB). |
| `.vmem` | Virtual machine memory file | VMware Workstation or Player (with its .vmx file) | Get a memory file from a real VMware snapshot and compare its first bytes with the .vmdk check. |
| `.hdd` | Parallels virtual disk | Parallels Desktop (macOS) | Get a real Parallels disk file and look for a fixed start block. |
| `.toast` | Toast disc image | Roxio Toast (macOS) | Get a real .toast file from Roxio Toast and look for a fixed start block. |

## Images (75)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.png` | PNG image | Bytes | Picture | PNG · JPEG · WebP | Photoshop, GIMP, Figma | ✓ |
| `.jpg` | JPEG image | Bytes | Picture | PNG · JPEG · WebP | Photoshop, Lightroom | ✓ |
| `.gif` | GIF image | Bytes | Picture | PNG · JPEG · WebP | Photoshop, GIMP, Ezgif | ✓ |
| `.webp` | WebP image | Bytes | Picture | PNG · JPEG · WebP | Squoosh, WebP Converter | ✓ |
| `.bmp` | BMP image | Bytes | Picture | PNG · JPEG · WebP | MS Paint, Photoshop | ✓ |
| `.ico` | ICO icon | Bytes | Picture | PNG · JPEG · WebP | IcoFX, Photoshop, GIMP | ✓ |
| `.cur` | CUR cursor | Bytes | Hex only | — | — | ✓ |
| `.tif` | TIFF image | Bytes | Hex only | — | Photoshop, Lightroom | ✓ |
| `.svg` | SVG image | Text | Picture | PNG · JPEG · WebP | Illustrator, Inkscape | ✓ |
| `.psd` | Photoshop image | Bytes | Hex only | — | Adobe Photoshop | ✓ |
| `.heic` | HEIC photo | Bytes | Hex only | — | — | ✓ |
| `.avif` | AVIF image | Bytes | Picture | PNG · JPEG · WebP | — | ✓ |
| `.jxl` | JPEG XL image | Bytes | Picture | — | — | ✓ |
| `.jp2` | JPEG 2000 image | Bytes | Hex only | — | — | ✓ |
| `.j2k` | JPEG 2000 codestream | Bytes | Hex only | — | — | ✓ |
| `.dds` | DDS texture | Bytes | Hex only | — | — | ✓ |
| `.exr` | OpenEXR image | Bytes | Hex only | — | — | ✓ |
| `.xcf` | GIMP image | Bytes | Hex only | — | — | ✓ |
| `.pnm` | PNM image | Bytes | Hex only | — | — | ✓ |
| `.cr2` | Canon RAW photo (CR2) | Bytes | Hex only | — | — | ✓ |
| `.cr3` | Canon RAW photo (CR3) | Bytes | Hex only | — | — | ✓ |
| `.orf` | Olympus RAW photo | Bytes | Hex only | — | — | ✓ |
| `.raf` | Fujifilm RAW photo | Bytes | Hex only | — | — | ✓ |
| `.x3f` | Sigma RAW photo | Bytes | Hex only | — | — | ✓ |
| `.rw2` | Panasonic RAW photo | Bytes | Hex only | — | — | ✓ |
| `.pcx` | PCX image | Bytes | Hex only | — | — | ✓ |
| `.qoi` | QOI image | Bytes | Hex only | — | — | ✓ |
| `.icns` | ICNS icon set | Bytes | Hex only | — | — | ✓ |
| `.mng` | MNG animation | Bytes | Hex only | — | — | ✓ |
| `.wmf` | WMF image | Bytes | Hex only | — | — | ✓ |
| `.emf` | EMF image | Bytes | Hex only | — | — | ✓ |
| `.icc` | ICC colour profile | Bytes | Hex only | — | — | ✓ |
| `.jpeg` | JPEG image | Alias (.jpg) | Picture | PNG · JPEG · WebP | Photoshop, Lightroom | ✓ |
| `.jpe` | JPEG image | Alias (.jpg) | Picture | PNG · JPEG · WebP | Photoshop, Lightroom | ✓ |
| `.jfif` | JPEG image (JFIF) | Alias (.jpg) | Picture | PNG · JPEG · WebP | Photoshop, Lightroom | ✓ |
| `.tiff` | TIFF image | Alias (.tif) | Hex only | — | Photoshop, Lightroom | ✓ |
| `.apng` | Animated PNG | Alias (.png) | Picture | PNG · JPEG · WebP | Photoshop, GIMP, Figma | ✓ |
| `.heif` | HEIF image | Alias (.heic) | Hex only | — | — | ✓ |
| `.heics` | HEIF image series | Alias (.heic) | Hex only | — | — | ✓ |
| `.heix` | HEIF image | Alias (.heic) | Hex only | — | — | ✓ |
| `.pbm` | Portable bitmap (PBM) | Alias (.pnm) | Hex only | — | — | ✓ |
| `.pgm` | Portable graymap (PGM) | Alias (.pnm) | Hex only | — | — | ✓ |
| `.ppm` | Portable pixmap (PPM) | Alias (.pnm) | Hex only | — | — | ✓ |
| `.tga` | TGA image | Bytes | Hex only | — | — | ✓ |
| `.psb` | Photoshop large image | Bytes | Hex only | — | — | ✓ |
| `.jng` | JPEG Network Graphic | Bytes | Hex only | — | — | ✓ |
| `.hdr` | Radiance HDR image | Text | Hex only | — | — | ✓ |
| `.crw` | Canon RAW photo (CRW) | Bytes | Hex only | — | — | ✓ |
| `.nef` | Nikon RAW photo | Bytes | Hex only | — | — | ✓ |
| `.arw` | Sony RAW photo | Bytes | Hex only | — | — | ✓ |
| `.dng` | Adobe DNG RAW photo | Bytes | Hex only | — | — | ✓ |
| `.pef` | Pentax RAW photo | Bytes | Hex only | — | — | ✓ |
| `.sr2` | Sony RAW photo (SR2) | Bytes | Hex only | — | — | ✓ |
| `.3fr` | Hasselblad RAW photo | Bytes | Hex only | — | — | ✓ |
| `.iiq` | Phase One RAW photo | Bytes | Hex only | — | — | ✓ |
| `.xpm` | XPM image | Text | Text | Text | — | ✓ |
| `.xbm` | XBM image | Text | Text | Text | — | ✓ |
| `.wbmp` | WBMP image | Bytes | Hex only | — | — | ✓ |
| `.czi` | Zeiss CZI microscopy image | Bytes | Hex only | — | ZEN, ImageJ, QuPath | ✓ |
| `.nrw` | Nikon RAW photo (NRW) | Bytes | Hex only | — | Nikon ViewNX, Capture One, darktable | ✓ |
| `.srw` | Samsung RAW photo (SRW) | Bytes | Hex only | — | Samsung RAW Converter, darktable, RawTherapee | ✓ |
| `.erf` | Epson RAW photo (ERF) | Bytes | Hex only | — | Capture One, darktable, RawTherapee | ✓ |
| `.rwl` | Leica RAW photo (RWL) | Bytes | Hex only | — | Leica DNG Converter, darktable | ✓ |
| `.kdc` | Kodak RAW photo (KDC) | Bytes | Hex only | — | Kodak PhotoDesk, darktable, RawTherapee | ✓ |
| `.dcr` | Kodak RAW photo (DCR) | Bytes | Hex only | — | Kodak PhotoDesk, darktable, RawTherapee | ✓ |
| `.mef` | Mamiya RAW photo (MEF) | Bytes | Hex only | — | Mamiya Digital Photo Studio, darktable | ✓ |
| `.fff` | Hasselblad RAW photo (FFF) | Bytes | Hex only | — | Phocus, darktable | ✓ |
| `.dpx` | DPX film frame | Bytes | Hex only | — | DaVinci Resolve, Nuke, ffmpeg | ✓ |
| `.jpx` | JPEG 2000 image (JPX) | Alias (.jp2) | Hex only | — | OpenJPEG, Kakadu, IrfanView | ✓ |
| `.dib` | Device-independent bitmap (DIB) | Name only | Hex only | — | Windows Paint, GIMP | — |
| `.clip` | Clip Studio Paint artwork | Name only | Hex only | — | Clip Studio Paint | — |
| `.aseprite` | Aseprite project | Name only | Hex only | — | Aseprite | — |
| `.kra` | Krita document (ZIP package) | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.ora` | OpenRaster image (ZIP package) | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.svgz` | Gzipped SVG | Bytes | Hex only | Unpack GZIP | — | ✓ |

## Documents (72)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.pdf` | PDF document | Bytes | PDF pages | Text · Page images | Adobe Acrobat, Foxit Reader | ✓ |
| `.doc` | Word 97-2003 document | Bytes | Document | Text · HTML | Microsoft Word, LibreOffice | ✓ |
| `.docx` | Word document (DOCX) | Bytes | Document | Text · HTML | Microsoft Word, Google Docs | ✓ |
| `.xls` | Excel 97-2003 spreadsheet | Bytes | Sheet table | CSV · JSON | Excel, LibreOffice Calc | ✓ |
| `.xlsx` | Excel spreadsheet (XLSX) | Bytes | Sheet table | CSV · JSON | Excel, Google Sheets, LibreOffice Calc | ✓ |
| `.ppt` | PowerPoint 97-2003 presentation | Bytes | Slides | Text outline | PowerPoint, LibreOffice Impress | ✓ |
| `.pptx` | PowerPoint presentation (PPTX) | Bytes | Slides | Text outline | PowerPoint, Google Slides | ✓ |
| `.odt` | OpenDocument text | Bytes | Document | Text · HTML | LibreOffice Writer, OpenOffice | ✓ |
| `.ods` | OpenDocument spreadsheet | Bytes | Sheet table | CSV · JSON | — | ✓ |
| `.odp` | OpenDocument presentation | Bytes | Slides | Text outline | LibreOffice Impress, OpenOffice | ✓ |
| `.odg` | OpenDocument drawing | Bytes | Hex only | — | — | ✓ |
| `.rtf` | RTF document | Bytes | Document | Text · HTML | Microsoft Word, WordPad | ✓ |
| `.ps` | PostScript document | Bytes | Hex only | — | — | ✓ |
| `.eps` | EPS image | Bytes | Hex only | — | — | ✓ |
| `.xps` | XPS document | Bytes | Hex only | Unpack ZIP | — | ✓ |
| `.vsd` | Visio drawing | Bytes | Hex only | — | — | ✓ |
| `.pub` | Publisher document | Bytes | Hex only | — | — | ✓ |
| `.docm` | Word macro-enabled document | Alias (.docx) | Document | Text · HTML | Microsoft Word, Google Docs | ✓ |
| `.dotx` | Word template (DOTX) | Alias (.docx) | Document | Text · HTML | Microsoft Word, Google Docs | ✓ |
| `.dotm` | Word macro-enabled template | Alias (.docx) | Document | Text · HTML | Microsoft Word, Google Docs | ✓ |
| `.xlsm` | Excel macro-enabled workbook | Alias (.xlsx) | Sheet table | CSV · JSON | Excel, Google Sheets, LibreOffice Calc | ✓ |
| `.xltx` | Excel template (XLTX) | Alias (.xlsx) | Sheet table | CSV · JSON | Excel, Google Sheets, LibreOffice Calc | ✓ |
| `.xltm` | Excel macro-enabled template | Alias (.xlsx) | Sheet table | CSV · JSON | Excel, Google Sheets, LibreOffice Calc | ✓ |
| `.pptm` | PowerPoint macro-enabled presentation | Alias (.pptx) | Slides | Text outline | PowerPoint, Google Slides | ✓ |
| `.ppsx` | PowerPoint slide show (PPSX) | Alias (.pptx) | Slides | Text outline | PowerPoint, Google Slides | ✓ |
| `.ppsm` | PowerPoint macro-enabled slide show | Alias (.pptx) | Slides | Text outline | PowerPoint, Google Slides | ✓ |
| `.ott` | OpenDocument text template | Alias (.odt) | Document | Text · HTML | LibreOffice Writer, OpenOffice | ✓ |
| `.ots` | OpenDocument spreadsheet template | Alias (.ods) | Sheet table | CSV · JSON | — | ✓ |
| `.otp` | OpenDocument presentation template | Alias (.odp) | Slides | Text outline | LibreOffice Impress, OpenOffice | ✓ |
| `.oxps` | OpenXPS document | Alias (.xps) | Hex only | Unpack ZIP | — | ✓ |
| `.dot` | Word 97-2003 template | Alias (.doc) | Document | Text · HTML | Microsoft Word, LibreOffice | ✓ |
| `.xlt` | Excel 97-2003 template | Alias (.xls) | Sheet table | CSV · JSON | Excel, LibreOffice Calc | ✓ |
| `.pot` | PowerPoint 97-2003 template | Alias (.ppt) | Slides | Text outline | PowerPoint, LibreOffice Impress | ✓ |
| `.pps` | PowerPoint 97-2003 slide show | Alias (.ppt) | Slides | Text outline | PowerPoint, LibreOffice Impress | ✓ |
| `.sxw` | OpenOffice 1.x text document | Alias (.odt) | Document | Text · HTML | LibreOffice Writer, OpenOffice | ✓ |
| `.sxc` | OpenOffice 1.x spreadsheet | Alias (.ods) | Sheet table | CSV · JSON | — | ✓ |
| `.sxi` | OpenOffice 1.x presentation | Alias (.odp) | Slides | Text outline | LibreOffice Impress, OpenOffice | ✓ |
| `.pages` | Apple Pages document (ZIP package) | Bytes | ZIP list | Unpack ZIP | Apple Pages | ✓ |
| `.numbers` | Apple Numbers spreadsheet (ZIP package) | Bytes | ZIP list | Unpack ZIP | Apple Numbers | ✓ |
| `.key` | Apple Keynote presentation (ZIP package) | Bytes | ZIP list | Unpack ZIP | Apple Keynote | ✓ |
| `.wps` | WPS Writer document | Bytes | Hex only | — | — | ✓ |
| `.wpd` | WordPerfect document | Bytes | Hex only | — | WordPerfect, LibreOffice | ✓ |
| `.wri` | Windows Write document | Bytes | Hex only | — | — | ✓ |
| `.abw` | AbiWord document | Text | Document | Text · HTML | — | ✓ |
| `.mht` | MIME HTML web page (MHT) | Text | Text | Text | — | ✓ |
| `.mhtml` | MIME HTML web page (MHTML) | Text | Text | Text | — | ✓ |
| `.fodt` | Flat OpenDocument text | Text | Document | Text · HTML | — | ✓ |
| `.fods` | Flat OpenDocument spreadsheet | Text | Document | Text · HTML | — | ✓ |
| `.fodp` | Flat OpenDocument presentation | Text | Document | Text · HTML | — | ✓ |
| `.hwp` | Hancom Hangul document | Bytes | Hex only | — | — | ✓ |
| `.one` | Microsoft OneNote section (ONE) | Name only | Hex only | — | Microsoft OneNote | — |
| `.potx` | PowerPoint template (POTX) | Alias (.pptx) | Slides | Text outline | Microsoft PowerPoint, LibreOffice Impress | ✓ |
| `.potm` | PowerPoint macro-enabled template (POTM) | Alias (.pptx) | Slides | Text outline | Microsoft PowerPoint, LibreOffice Impress | ✓ |
| `.sldx` | PowerPoint slide (SLDX) | Alias (.pptx) | Slides | Text outline | Microsoft PowerPoint, LibreOffice Impress | ✓ |
| `.sldm` | PowerPoint macro-enabled slide (SLDM) | Alias (.pptx) | Slides | Text outline | Microsoft PowerPoint, LibreOffice Impress | ✓ |
| `.ppam` | PowerPoint add-in (PPAM) | Alias (.pptx) | Slides | Text outline | Microsoft PowerPoint | ✓ |
| `.xlam` | Excel macro-enabled add-in (XLAM) | Alias (.xlsx) | Sheet table | CSV | Microsoft Excel | ✓ |
| `.vdx` | Visio XML drawing (VDX) | Text | Document | — | Microsoft Visio, LibreOffice Draw | ✓ |
| `.vsx` | Visio XML stencil (VSX) | Text | Document | — | Microsoft Visio | ✓ |
| `.vtx` | Visio XML template (VTX) | Text | Document | — | Microsoft Visio | ✓ |
| `.vss` | Visio stencil (VSS) | Bytes | Hex only | — | Microsoft Visio, LibreOffice Draw | ✓ |
| `.vst` | Visio template (VST) | Bytes | Hex only | — | Microsoft Visio | ✓ |
| `.hlp` | Windows Help file (HLP) | Bytes | Hex only | — | Windows Help (WinHlp32), Help Explorer Viewer | ✓ |
| `.xlsb` | Excel binary workbook (XLSB) | Bytes | Hex only | — | Microsoft Excel, LibreOffice Calc | ✓ |
| `.ai` | Adobe Illustrator artwork | Name only | Hex only | — | Adobe Illustrator, Inkscape, Affinity Designer | — |
| `.indd` | Adobe InDesign document | Name only | Hex only | — | Adobe InDesign | — |
| `.cdr` | CorelDRAW drawing | Name only | Hex only | — | CorelDRAW, Inkscape | — |
| `.qxd` | QuarkXPress document | Name only | Hex only | — | QuarkXPress | — |
| `.sla` | Scribus document | Name only | Hex only | — | Scribus | — |
| `.vsdx` | Visio drawing (VSDX) | Name only | Hex only | — | Microsoft Visio, diagrams.net | — |
| `.drawio` | diagrams.net diagram | Name only | Hex only | — | diagrams.net (draw.io) | — |
| `.mpp` | Microsoft Project plan | Name only | Hex only | — | Microsoft Project, ProjectLibre | — |

## Data (78)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.accda` | Access add-in (ACCDA) | Alias (.accdb) | Hex only | — | Microsoft Access | ✓ |
| `.mda` | Access add-in (MDA) | Alias (.mdb) | Hex only | — | Microsoft Access | ✓ |
| `.mdw` | Access workgroup file (MDW) | Alias (.mdb) | Hex only | — | Microsoft Access | ✓ |
| `.sqlite` | SQLite database | Bytes | Hex only | — | SQLite CLI, DB Browser | ✓ |
| `.parquet` | Apache Parquet data | Bytes | Hex only | — | Apache Spark, Pandas | ✓ |
| `.avro` | Apache Avro data | Bytes | Hex only | — | Hadoop, Apache Kafka | ✓ |
| `.h5` | HDF5 data | Bytes | Hex only | — | TensorFlow, H5py | ✓ |
| `.pcap` | Packet capture (pcap) | Bytes | Hex only | — | — | ✓ |
| `.pcapng` | Packet capture (pcapng) | Bytes | Hex only | — | — | ✓ |
| `.torrent` | Torrent file | Bytes | Hex only | — | — | ✓ |
| `.plist` | Apple property list | Bytes | Hex only | — | — | ✓ |
| `.reg` | Windows registry hive | Bytes | Hex only | — | — | ✓ |
| `.db` | SQLite database (.db) | Alias (.sqlite) | Hex only | — | SQLite, DB Browser | ✓ |
| `.sqlite3` | SQLite database (.sqlite3) | Alias (.sqlite) | Hex only | — | SQLite CLI, DB Browser | ✓ |
| `.pem` | PEM certificate or key | Text | Text | Text | — | ✓ |
| `.asc` | PGP armored text | Alias (.pem) | Text | Text | — | ✓ |
| `.mat` | MATLAB data | Bytes | Hex only | — | — | ✓ |
| `.dbf` | dBASE table | Bytes | Hex only | — | FoxPro, dBase | ✓ |
| `.dta` | Stata data file (DTA) | Bytes | Hex only | — | Stata, pandas (read_stata) | ✓ |
| `.mdb` | Access database (MDB) | Bytes | Hex only | — | MS Access, MDB Viewer | ✓ |
| `.accdb` | Access database (ACCDB) | Bytes | Hex only | — | MS Access | ✓ |
| `.mdf` | SQL Server database | Bytes | Hex only | — | Microsoft SQL Server | ✓ |
| `.ldf` | SQL Server log | Bytes | Hex only | — | Microsoft SQL Server | ✓ |
| `.sas7bdat` | SAS data set | Bytes | Hex only | — | — | ✓ |
| `.feather` | Feather data file | Bytes | Hex only | — | Pandas, Apache Arrow | ✓ |
| `.orc` | Apache ORC data | Bytes | Hex only | — | Apache Hive, Spark | ✓ |
| `.arrow` | Apache Arrow data | Bytes | Hex only | — | — | ✓ |
| `.rdata` | R data file | Bytes | Hex only | — | — | ✓ |
| `.rds` | R data file (RDS) | Bytes | Hex only | — | — | ✓ |
| `.nc` | NetCDF data | Bytes | Hex only | — | — | ✓ |
| `.fits` | FITS astronomy data | Text | Hex only | — | — | ✓ |
| `.crt` | X.509 certificate | Bytes | Hex only | — | — | ✓ |
| `.cer` | X.509 certificate (CER) | Bytes | Hex only | — | — | ✓ |
| `.der` | DER certificate or key | Bytes | Hex only | — | — | ✓ |
| `.p12` | PKCS#12 key store (P12) | Bytes | Hex only | — | — | ✓ |
| `.pfx` | PKCS#12 key store (PFX) | Bytes | Hex only | — | — | ✓ |
| `.gpg` | GnuPG encrypted or signed file | Text | Hex only | — | — | ✓ |
| `.shp` | ESRI Shapefile | Bytes | Hex only | — | QGIS, ArcGIS, GDAL | ✓ |
| `.shx` | ESRI shape index (SHX) | Bytes | Hex only | — | QGIS, ArcGIS, GDAL | ✓ |
| `.p7b` | PKCS#7 certificate bundle (P7B) | Text | Text | Text | Windows, OpenSSL, Java keytool | ✓ |
| `.csr` | Certificate signing request (CSR) | Text | Text | Text | OpenSSL, Windows certreq | ✓ |
| `.pgp` | OpenPGP data (PGP) | Text | Hex only | — | GnuPG, PGP | ✓ |
| `.inf` | Setup information (INF) | Text | Text | Text | Windows, text editors | ✓ |
| `.kdbx` | KeePass database | Bytes | Hex only | — | KeePass, KeePassXC | ✓ |
| `.jks` | Java key store | Bytes | Hex only | — | — | ✓ |
| `.evt` | Windows event log (EVT) | Bytes | Hex only | — | Windows Event Viewer, EventLog Inspector | ✓ |
| `.pf` | Windows Prefetch file | Bytes | Hex only | — | Windows, WinPrefetchView | ✓ |
| `.mdmp` | Windows minidump | Bytes | Hex only | — | WinDbg, Visual Studio | ✓ |
| `.hdmp` | Windows heap dump (HDMP) | Bytes | Hex only | — | WinDbg, Visual Studio | ✓ |
| `.kdmp` | Windows kernel crash dump | Bytes | Hex only | — | WinDbg, BlueScreenView | ✓ |
| `.bom` | macOS bill of materials (BOM) | Bytes | Hex only | — | macOS Installer, pkgutil | ✓ |
| `.swp` | Vim swap file | Bytes | Hex only | — | Vim, Neovim | ✓ |
| `.bcd` | Windows boot configuration (BCD) | Bytes | Hex only | — | Windows, bcdedit | ✓ |
| `.hiv` | Windows NT registry hive (HIV) | Bytes | Hex only | — | Windows Registry Editor, RegRipper | ✓ |
| `.nls` | Windows language support data (NLS) | Name only | Hex only | — | Windows | — |
| `.etl` | Windows trace log (ETL) | Name only | Hex only | — | Windows Performance Analyzer, tracerpt | — |
| `.cat` | Windows security catalog (CAT) | Name only | Hex only | — | Windows, signtool | — |
| `.gpkg` | GeoPackage (SQLite) | Bytes | Hex only | — | QGIS, GDAL, SpatiaLite | ✓ |
| `.cdf` | NetCDF classic data (CDF) | Bytes | Hex only | — | Panoply, MATLAB, Python (netCDF4) | ✓ |
| `.sav` | SPSS data file (SAV) | Bytes | Hex only | — | IBM SPSS, PSPP, R (haven) | ✓ |
| `.tnef` | TNEF email attachment (winmail.dat) | Bytes | Hex only | — | Microsoft Outlook, TNEF tools | ✓ |
| `.warc` | WARC web archive | Text | Text | Text | Internet Archive tools (warcio), VS Code | ✓ |
| `.xpt` | SAS transport data (XPORT) | Text | Text | Text | SAS, R (haven), Python (pyreadstat) | ✓ |
| `.mif` | MapInfo Interchange (MIF) | Name only | Text | Text | MapInfo Pro, QGIS, GDAL | — |
| `.esp` | Bethesda plugin (ESP) | Name only | Hex only | — | Bethesda games, xEdit | — |
| `.esm` | Bethesda master file (ESM) | Name only | Hex only | — | Bethesda games, xEdit | — |
| `.hdf` | HDF4 data | Name only | Hex only | — | HDFView, MATLAB, Python | — |
| `.mxd` | ArcGIS map project (MXD) | Name only | Hex only | — | ArcGIS | — |
| `.kdb` | KeePass 1.x database | Name only | Hex only | — | KeePass 1.x, KeePassXC | — |
| `.ofx` | Open Financial Exchange (OFX) | Text | Text | Text | Quicken, finance apps, VS Code | ✓ |
| `.qif` | Quicken Interchange Format (QIF) | Text | Text | Text | Quicken, GnuCash | ✓ |
| `.ris` | RIS bibliography | Text | Text | Text | Zotero, EndNote, Mendeley | ✓ |
| `.ppk` | PuTTY private key | Text | Text | Text | PuTTY, PuTTYgen | ✓ |
| `.fasta` | FASTA sequence data | Text | Text | Text | Biopython, UGENE, SnapGene | ✓ |
| `.fastq` | FASTQ sequence reads | Text | Text | Text | FastQC, Biopython, Galaxy | ✓ |
| `.sam` | SAM alignment file | Text | Text | Text | samtools, IGV | ✓ |
| `.bam` | BAM alignment file | Bytes | Hex only | — | samtools, IGV | ✓ |
| `.mol` | MDL Molfile (chemistry) | Text | Text | Text | RDKit, ChemDraw, Avogadro | ✓ |

## Text (59)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.txt` | Plain text | Text | Text | Text | Notepad++, VS Code, Nano | ✓ |
| `.md` | Markdown text | Text | Markdown | HTML · Text | GitHub, Obsidian, Jekyll | ✓ |
| `.rst` | reStructuredText | Text | Text | Text | — | ✓ |
| `.adoc` | AsciiDoc | Text | Text | Text | — | ✓ |
| `.org` | Org-mode notes | Text | Text | Text | — | ✓ |
| `.tex` | TeX source | Text | Text | Text | TeX Live, Overleaf, MiKTeX | ✓ |
| `.bib` | BibTeX bibliography | Text | Text | Text | — | ✓ |
| `.csv` | CSV table | Text | Table | CSV · TSV · JSON · HTML | Pandas, Excel, CSVKit, OpenRefine | ✓ |
| `.tsv` | TSV table | Text | Table | CSV · TSV · JSON · HTML | Pandas, Excel, Notepad++ | ✓ |
| `.html` | HTML page | Text | HTML page | Page · Clean HTML · Text | VS Code, Chrome DevTools | ✓ |
| `.xml` | XML data | Text | Text | Text | Notepad++, XML Notepad | ✓ |
| `.json` | JSON data | Text | JSON | Pretty · Compact · CSV | — | ✓ |
| `.jsonl` | JSON lines | Text | Text | Text | — | ✓ |
| `.ndjson` | Newline-delimited JSON | Text | Text | Text | — | ✓ |
| `.geojson` | GeoJSON data | Text | JSON | Pretty · Compact · CSV | — | ✓ |
| `.ipynb` | Jupyter notebook | Text | JSON | Pretty · Compact · CSV | Jupyter Notebook, Google Colab | ✓ |
| `.webmanifest` | Web app manifest | Text | JSON | Pretty · Compact · CSV | — | ✓ |
| `.yaml` | YAML data | Text | Text | Text | PyYAML, Kubernetes, Ansible | ✓ |
| `.toml` | TOML data | Text | Text | Text | VS Code, Sublime Text | ✓ |
| `.ini` | INI settings | Text | Text | Text | Notepad++, VS Code | ✓ |
| `.properties` | Properties settings | Text | Text | Text | — | ✓ |
| `.env` | Environment settings | Text | Text | Text | — | ✓ |
| `.log` | Log file | Text | Text | Text | Notepad++, VS Code, Logstash | ✓ |
| `.nfo` | Info text | Text | Text | Text | — | ✓ |
| `.srt` | SubRip subtitles | Text | Text | Text | — | ✓ |
| `.vtt` | WebVTT subtitles | Text | Text | Text | — | ✓ |
| `.ass` | Advanced SubStation subtitles | Text | Text | Text | — | ✓ |
| `.ssa` | SubStation subtitles | Text | Text | Text | — | ✓ |
| `.sub` | MicroDVD subtitles | Text | Text | Text | — | ✓ |
| `.lrc` | Lyrics file | Text | Text | Text | — | ✓ |
| `.sfv` | Checksum list | Text | Text | Text | — | ✓ |
| `.m3u` | M3U playlist | Text | Text | Text | — | ✓ |
| `.m3u8` | M3U8 playlist | Text | Text | Text | — | ✓ |
| `.pls` | PLS playlist | Text | Text | Text | — | ✓ |
| `.text` | Plain text | Alias (.txt) | Text | Text | Notepad++, VS Code, Nano | ✓ |
| `.markdown` | Markdown text | Alias (.md) | Markdown | HTML · Text | GitHub, Obsidian, Jekyll | ✓ |
| `.mdown` | Markdown text | Alias (.md) | Markdown | HTML · Text | GitHub, Obsidian, Jekyll | ✓ |
| `.yml` | YAML data | Alias (.yaml) | Text | Text | PyYAML, Kubernetes, Ansible | ✓ |
| `.conf` | Configuration file | Alias (.ini) | Text | Text | Vim, Nano, VS Code | ✓ |
| `.cfg` | Configuration file | Alias (.ini) | Text | Text | Any text editor | ✓ |
| `.tab` | TSV table | Alias (.tsv) | Table | CSV · TSV · JSON · HTML | Pandas, Excel, Notepad++ | ✓ |
| `.htm` | HTML page | Alias (.html) | HTML page | Page · Clean HTML · Text | VS Code, Chrome DevTools | ✓ |
| `.xhtml` | XHTML page | Alias (.html) | HTML page | Page · Clean HTML · Text | VS Code, Chrome DevTools | ✓ |
| `.rss` | RSS feed (XML) | Text | Text | Text | — | ✓ |
| `.atom` | Atom feed (XML) | Text | Text | Text | — | ✓ |
| `.opml` | OPML outline (XML) | Text | Text | Text | — | ✓ |
| `.kml` | KML map data (XML) | Text | Text | Text | — | ✓ |
| `.gpx` | GPS track (XML) | Text | Text | Text | — | ✓ |
| `.osm` | OpenStreetMap data (XML) | Text | Text | Text | JOSM, Osmosis, QGIS | ✓ |
| `.xspf` | XSPF playlist (XML) | Text | Text | Text | VLC, Clementine, foobar2000 | ✓ |
| `.xsd` | XML schema | Text | Text | Text | — | ✓ |
| `.xsl` | XSLT style sheet | Text | Text | Text | — | ✓ |
| `.nzb` | NZB download list (XML) | Text | Text | Text | — | ✓ |
| `.ttml` | Timed Text Markup (TTML) | Text | Text | Text | Video players, caption tools, VS Code | ✓ |
| `.mods` | MODS metadata (XML) | Text | Text | Text | Library systems, VS Code | ✓ |
| `.mei` | MEI music encoding (XML) | Text | Text | Text | Verovio, VS Code | ✓ |
| `.jsonld` | JSON-LD data | Text | Text | Text | VS Code, JSON-LD Playground, Apache Jena | ✓ |
| `.desktop` | Desktop entry | Text | Text | Text | Linux desktops, VS Code | ✓ |
| `.url` | Internet shortcut (URL) | Text | Text | Text | Windows, text editors | ✓ |

## Code (89)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.js` | JavaScript | Text | Text | Text | Node.js, React, Angular | ✓ |
| `.ts` | TypeScript | Text | Text | Text | VS Code, Angular, Deno | ✓ |
| `.jsx` | React JSX | Text | Text | Text | — | ✓ |
| `.tsx` | TypeScript JSX | Text | Text | Text | — | ✓ |
| `.css` | CSS style sheet | Text | Text | Text | Tailwind, Bootstrap, Sass | ✓ |
| `.scss` | Sass style sheet (SCSS) | Text | Text | Text | Sass, Bootstrap | ✓ |
| `.sass` | Sass style sheet (indented) | Text | Text | Text | — | ✓ |
| `.less` | Less style sheet | Text | Text | Text | LESS | ✓ |
| `.py` | Python script | Text | Text | Text | PyCharm, Jupyter, VS Code | ✓ |
| `.rb` | Ruby script | Text | Text | Text | RubyMine, VS Code | ✓ |
| `.go` | Go source | Text | Text | Text | GoLand, VS Code, Go Compiler | ✓ |
| `.rs` | Rust source | Text | Text | Text | Rust Compiler, Cargo, Clippy | ✓ |
| `.c` | C source | Text | Text | Text | GCC, Clang, CodeBlocks | ✓ |
| `.h` | C header | Text | Text | Text | — | ✓ |
| `.cpp` | C++ source | Text | Text | Text | Visual Studio, CMake | ✓ |
| `.hpp` | C++ header | Text | Text | Text | — | ✓ |
| `.cs` | C# source | Text | Text | Text | — | ✓ |
| `.java` | Java source | Text | Text | Text | IntelliJ, Eclipse, NetBeans | ✓ |
| `.kt` | Kotlin source | Text | Text | Text | — | ✓ |
| `.kts` | Kotlin script | Text | Text | Text | — | ✓ |
| `.swift` | Swift source | Text | Text | Text | Xcode, Swift Playgrounds | ✓ |
| `.php` | PHP script | Text | Text | Text | PHP, Laravel, WordPress | ✓ |
| `.asp` | Active Server Page (ASP) | Text | Text | Text | Visual Studio, Adobe Dreamweaver, Notepad++ | ✓ |
| `.aspx` | ASP.NET page (ASPX) | Text | Text | Text | Visual Studio, Adobe Dreamweaver, Notepad++ | ✓ |
| `.ahk` | AutoHotkey script | Text | Text | Text | AutoHotkey, VS Code | ✓ |
| `.applescript` | AppleScript | Text | Text | Text | Script Editor (macOS), Automator | ✓ |
| `.au3` | AutoIt script | Text | Text | Text | AutoIt, SciTE | ✓ |
| `.bas` | BASIC source | Text | Text | Text | FreeBASIC, QB64, VS Code | ✓ |
| `.erb` | Embedded Ruby template (ERB) | Text | Text | Text | Ruby on Rails, VS Code | ✓ |
| `.jsp` | JavaServer Pages (JSP) | Text | Text | Text | Apache Tomcat, Eclipse, IntelliJ IDEA | ✓ |
| `.for` | Fortran source | Text | Text | Text | gfortran, VS Code | ✓ |
| `.f77` | Fortran 77 source | Text | Text | Text | gfortran, VS Code | ✓ |
| `.sh` | Shell script | Text | Text | Text | Bash, Zsh, Terminal | ✓ |
| `.bash` | Bash script | Text | Text | Text | — | ✓ |
| `.zsh` | Zsh script | Text | Text | Text | — | ✓ |
| `.fish` | Fish shell script | Text | Text | Text | — | ✓ |
| `.bat` | Batch file | Text | Text | Text | CMD, PowerShell | ✓ |
| `.cmd` | Batch file | Text | Text | Text | — | ✓ |
| `.ps1` | PowerShell script | Text | Text | Text | — | ✓ |
| `.lua` | Lua script | Text | Text | Text | Lua, Love2D, Corona SDK | ✓ |
| `.pl` | Perl script | Text | Text | Text | Perl, Strawberry Perl, Padre | ✓ |
| `.r` | R source | Text | Text | Text | RStudio, Jupyter Notebook | ✓ |
| `.dart` | Dart source | Text | Text | Text | Dart SDK, Flutter | ✓ |
| `.vue` | Vue component | Text | Text | Text | Vue.js, Nuxt.js | ✓ |
| `.svelte` | Svelte component | Text | Text | Text | Svelte | ✓ |
| `.graphql` | GraphQL query | Text | Text | Text | — | ✓ |
| `.diff` | Diff patch | Text | Text | Text | — | ✓ |
| `.patch` | Diff patch | Text | Text | Text | — | ✓ |
| `.dockerfile` | Dockerfile | Text | Text | Text | — | ✓ |
| `.cmake` | CMake script | Text | Text | Text | CMake, Ninja | ✓ |
| `.mk` | Makefile | Text | Text | Text | GNU Make | ✓ |
| `.gradle` | Gradle build script | Text | Text | Text | Gradle, Android Studio | ✓ |
| `.proto` | Protocol Buffers definition | Text | Text | Text | — | ✓ |
| `.asm` | Assembly source | Text | Text | Text | — | ✓ |
| `.s` | Assembly source | Text | Text | Text | — | ✓ |
| `.hs` | Haskell source | Text | Text | Text | — | ✓ |
| `.ex` | Elixir source | Text | Text | Text | — | ✓ |
| `.exs` | Elixir script | Text | Text | Text | — | ✓ |
| `.erl` | Erlang source | Text | Text | Text | — | ✓ |
| `.clj` | Clojure source | Text | Text | Text | — | ✓ |
| `.cljs` | ClojureScript source | Text | Text | Text | — | ✓ |
| `.scala` | Scala source | Text | Text | Text | IntelliJ, Scala IDE | ✓ |
| `.groovy` | Groovy source | Text | Text | Text | — | ✓ |
| `.vb` | Visual Basic source | Text | Text | Text | — | ✓ |
| `.vbs` | VBScript | Text | Text | Text | — | ✓ |
| `.fs` | F# source | Text | Text | Text | — | ✓ |
| `.fsx` | F# script | Text | Text | Text | — | ✓ |
| `.elm` | Elm source | Text | Text | Text | — | ✓ |
| `.nim` | Nim source | Text | Text | Text | — | ✓ |
| `.zig` | Zig source | Text | Text | Text | — | ✓ |
| `.jl` | Julia source | Text | Text | Text | — | ✓ |
| `.tcl` | Tcl script | Text | Text | Text | — | ✓ |
| `.awk` | AWK script | Text | Text | Text | — | ✓ |
| `.coffee` | CoffeeScript | Text | Text | Text | — | ✓ |
| `.sql` | SQL script | Text | Text | Text | MySQL, PostgreSQL, Oracle | ✓ |
| `.mjs` | JavaScript module | Alias (.js) | Text | Text | Node.js, React, Angular | ✓ |
| `.cjs` | JavaScript (CommonJS) | Alias (.js) | Text | Text | Node.js, React, Angular | ✓ |
| `.pyw` | Python windowed script | Alias (.py) | Text | Text | PyCharm, Jupyter, VS Code | ✓ |
| `.cc` | C++ source | Alias (.cpp) | Text | Text | Visual Studio, CMake | ✓ |
| `.cxx` | C++ source | Alias (.cpp) | Text | Text | Visual Studio, CMake | ✓ |
| `.hxx` | C++ header | Alias (.hpp) | Text | Text | — | ✓ |
| `.gql` | GraphQL query | Alias (.graphql) | Text | Text | — | ✓ |
| `.pas` | Pascal source | Text | Text | Text | — | ✓ |
| `.f90` | Fortran source | Text | Text | Text | — | ✓ |
| `.cob` | COBOL source | Text | Text | Text | — | ✓ |
| `.cbl` | COBOL source | Text | Text | Text | — | ✓ |
| `.ada` | Ada source | Text | Text | Text | — | ✓ |
| `.d` | D source | Text | Text | Text | — | ✓ |
| `.sv` | SystemVerilog source | Text | Text | Text | — | ✓ |

## Ebooks & comics (21)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.epub` | EPUB ebook | Bytes | Document | Text | — | ✓ |
| `.mobi` | MOBI ebook | Bytes | Hex only | — | — | ✓ |
| `.pdb` | PalmDOC book | Bytes | Hex only | — | — | ✓ |
| `.chm` | CHM help file | Bytes | Hex only | — | — | ✓ |
| `.lit` | LIT ebook | Bytes | Hex only | — | — | ✓ |
| `.djvu` | DjVu document | Bytes | Hex only | — | — | ✓ |
| `.cbz` | Comic book archive (CBZ) | Bytes | Comic pages | — | — | ✓ |
| `.fb2` | FictionBook ebook | Text | Document | Text | — | ✓ |
| `.azw` | Kindle ebook (AZW) | Alias (.mobi) | Hex only | — | — | ✓ |
| `.azw3` | Kindle ebook (AZW3) | Alias (.mobi) | Hex only | — | — | ✓ |
| `.prc` | PalmDOC ebook (PRC) | Alias (.mobi) | Hex only | — | — | ✓ |
| `.cbr` | Comic book RAR archive (CBR) | Alias (.rar) | Hex only | — | WinRAR, PeaZip | ✓ |
| `.cb7` | Comic book 7z archive (CB7) | Alias (.7z) | Hex only | — | 7-Zip, WinRAR | ✓ |
| `.cbt` | Comic book TAR archive (CBT) | Alias (.tar) | Hex only | — | — | ✓ |
| `.ibooks` | Apple iBooks ebook | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.kfx` | Kindle KFX ebook | Name only | Hex only | — | Kindle app (Amazon) | — |
| `.kf8` | Kindle Format 8 ebook (KF8) | Alias (.mobi) | Hex only | — | Calibre, Kindle app (Amazon) | ✓ |
| `.opf` | EPUB package (OPF) | Text | Text | Text | Calibre, Adobe Digital Editions, Sigil | ✓ |
| `.fb3` | FictionBook 3 ebook (FB3) | Text | Document | Text | FBReader, Calibre, AlReader | ✓ |
| `.dtb` | DAISY Digital Talking Book (DTB) | Name only | Hex only | — | DAISY players, Thorium Reader | — |
| `.lrf` | Sony BBeB ebook | Bytes | Hex only | — | — | ✓ |

## Archives (64)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.zip` | ZIP archive | Bytes | ZIP list | Unpack ZIP | WinRAR, 7-Zip, macOS Archive Utility | ✓ |
| `.gz` | Gzip archive | Bytes | Hex only | Unpack GZIP | Pandas, gzip, Spark | ✓ |
| `.bz2` | Bzip2 archive | Bytes | Hex only | — | bzip2, WinRAR | ✓ |
| `.xz` | XZ archive | Bytes | Hex only | — | xz, tar.xz | ✓ |
| `.zst` | Zstandard archive | Bytes | Hex only | — | zstd, tar.zst | ✓ |
| `.lz4` | LZ4 archive | Bytes | Hex only | — | — | ✓ |
| `.7z` | 7-Zip archive | Bytes | Hex only | — | 7-Zip, WinRAR | ✓ |
| `.rar` | RAR archive | Bytes | Hex only | — | WinRAR, PeaZip | ✓ |
| `.tar` | TAR archive | Bytes | Hex only | — | — | ✓ |
| `.cab` | CAB archive | Bytes | Hex only | — | Windows Installer, cabextract | ✓ |
| `.z` | Compress archive (.Z) | Bytes | Hex only | — | — | ✓ |
| `.a` | Unix ar archive | Bytes | Hex only | — | ar, ranlib, GCC | ✓ |
| `.rpm` | RPM package | Bytes | Hex only | — | — | ✓ |
| `.cpio` | CPIO archive | Bytes | Hex only | — | — | ✓ |
| `.wim` | Windows imaging file (WIM) | Bytes | Hex only | — | DISM, Windows ADK | ✓ |
| `.deb` | Debian package | Bytes | Hex only | — | — | ✓ |
| `.jar` | Java archive | Bytes | ZIP list | Unpack ZIP | JDK, Maven, Gradle | ✓ |
| `.apk` | Android app package | Bytes | ZIP list | Unpack ZIP | Android Studio, APKTool | ✓ |
| `.war` | Java web archive (WAR) | Alias (.jar) | ZIP list | Unpack ZIP | Tomcat, WildFly | ✓ |
| `.ear` | Java enterprise archive (EAR) | Alias (.jar) | ZIP list | Unpack ZIP | JBoss, WebSphere | ✓ |
| `.tgz` | Gzipped tar archive | Alias (.gz) | Hex only | Unpack GZIP | Pandas, gzip, Spark | ✓ |
| `.taz` | Gzipped tar archive | Alias (.gz) | Hex only | Unpack GZIP | Pandas, gzip, Spark | ✓ |
| `.tbz` | Bzip2 tar archive | Alias (.bz2) | Hex only | — | bzip2, WinRAR | ✓ |
| `.tbz2` | Bzip2 tar archive | Alias (.bz2) | Hex only | — | bzip2, WinRAR | ✓ |
| `.txz` | XZ tar archive | Alias (.xz) | Hex only | — | xz, tar.xz | ✓ |
| `.arj` | ARJ archive | Bytes | Hex only | — | — | ✓ |
| `.arc` | ARC archive | Bytes | Hex only | — | The Unarchiver, Total Commander | ✓ |
| `.lzh` | LHA/LZH archive | Bytes | Hex only | — | — | ✓ |
| `.lha` | LHA archive | Bytes | Hex only | — | — | ✓ |
| `.zpaq` | ZPAQ archive | Bytes | Hex only | — | — | ✓ |
| `.lzma` | LZMA archive | Bytes | Hex only | — | 7-Zip, LZMA Utils | ✓ |
| `.br` | Brotli stream | Name only | Hex only | — | Brotli tool (brotli), PeaZip | — |
| `.par2` | Parity archive (PAR2) | Bytes | Hex only | — | — | ✓ |
| `.sit` | StuffIt archive | Bytes | Hex only | — | — | ✓ |
| `.sitx` | StuffIt X archive | Bytes | Hex only | — | — | ✓ |
| `.hqx` | BinHex archive (HQX) | Text | Text | Text | StuffIt Expander, The Unarchiver | ✓ |
| `.xar` | XAR archive | Bytes | Hex only | — | — | ✓ |
| `.xpi` | Firefox add-on package | Bytes | ZIP list | Unpack ZIP | Mozilla Firefox | ✓ |
| `.crx` | Chrome extension package | Bytes | Hex only | — | — | ✓ |
| `.ipa` | iOS app package | Bytes | ZIP list | Unpack ZIP | Xcode, iTunes | ✓ |
| `.appx` | Windows app package (APPX) | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.msix` | Windows app package (MSIX) | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.nupkg` | NuGet package | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.vsix` | Visual Studio extension | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.whl` | Python wheel | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.egg` | Python egg | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.gem` | Ruby gem package | Bytes | Hex only | — | — | ✓ |
| `.aar` | Android library archive | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.ar` | Unix ar archive (AR) | Bytes | Hex only | — | GNU ar, 7-Zip, WinRAR | ✓ |
| `.aab` | Android App Bundle (AAB) | Bytes | ZIP list | Unpack ZIP | Android Studio, bundletool | ✓ |
| `.appxbundle` | Windows app bundle (APPXBUNDLE) | Bytes | ZIP list | Unpack ZIP | Windows, MakeAppx | ✓ |
| `.dms` | Amiga DiskMasher archive (DMS) | Bytes | Hex only | — | WinUAE, xDMS, The Unarchiver | ✓ |
| `.swm` | Windows Imaging split file (SWM) | Bytes | Hex only | — | DISM, 7-Zip | ✓ |
| `.esd` | Windows Electronic Software Download (ESD) | Bytes | Hex only | — | DISM, Wimlib | ✓ |
| `.kmz` | KMZ map archive | Bytes | ZIP list | Unpack ZIP | Google Earth, Google Maps | ✓ |
| `.ace` | ACE archive | Name only | Hex only | — | WinRAR, unace | — |
| `.alz` | ALZip archive | Name only | Hex only | — | ALZip, Bandizip | — |
| `.lz` | Lzip archive | Name only | Hex only | — | lzip | — |
| `.lzo` | LZO compressed file | Name only | Hex only | — | lzop | — |
| `.pea` | PeaZip archive | Name only | Hex only | — | PeaZip | — |
| `.par` | Parity archive (PAR) | Name only | Hex only | — | QuickPar, MultiPar | — |
| `.pkg` | macOS installer package | Name only | Hex only | — | macOS Installer, pkgutil | — |
| `.vpk` | Valve pak archive | Name only | Hex only | — | Valve games, GCFScape | — |
| `.wad` | Doom or Quake WAD archive | Name only | Hex only | — | Doom engine, Slade | — |

## Sound (54)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.mp3` | MP3 audio | Bytes | Sound | — | VLC, Audacity, iTunes | ✓ |
| `.wav` | WAV audio | Bytes | Sound | — | Audacity, FL Studio, Logic Pro | ✓ |
| `.flac` | FLAC audio | Bytes | Sound | — | VLC, Foobar2000, Audacity | ✓ |
| `.ogg` | Ogg audio | Bytes | Sound | — | VLC, Audacity | ✓ |
| `.opus` | Opus audio | Bytes | Sound | — | Discord, WhatsApp, FFmpeg | ✓ |
| `.aac` | AAC audio | Bytes | Sound | — | iTunes, QuickTime, Audacity | ✓ |
| `.wma` | WMA audio | Bytes | Sound | — | Windows Media Player, VLC | ✓ |
| `.wv` | WavPack audio | Bytes | Hex only | — | — | ✓ |
| `.ape` | Monkey's Audio | Bytes | Hex only | — | — | ✓ |
| `.mpc` | Musepack audio | Bytes | Hex only | — | — | ✓ |
| `.au` | AU audio | Bytes | Sound | — | — | ✓ |
| `.snd` | Sound audio (SND) | Bytes | Sound | — | VLC, FFmpeg, Audacity | ✓ |
| `.ra` | RealAudio | Bytes | Hex only | — | RealPlayer, VLC, FFmpeg | ✓ |
| `.caf` | Core Audio file | Bytes | Sound | — | — | ✓ |
| `.aiff` | AIFF audio | Bytes | Sound | — | — | ✓ |
| `.amr` | AMR audio | Bytes | Sound | — | — | ✓ |
| `.mid` | MIDI music | Bytes | MIDI player | — | — | ✓ |
| `.rmi` | RIFF MIDI music | Bytes | MIDI player | — | — | ✓ |
| `.m4a` | M4A audio | Bytes | Sound | — | Apple Music, QuickTime | ✓ |
| `.oga` | Ogg audio | Alias (.ogg) | Sound | — | VLC, Audacity | ✓ |
| `.spx` | Speex audio (Ogg) | Alias (.ogg) | Sound | — | VLC, Audacity | ✓ |
| `.aif` | AIFF audio | Alias (.aiff) | Sound | — | — | ✓ |
| `.aifc` | AIFF-C audio | Alias (.aiff) | Sound | — | — | ✓ |
| `.midi` | MIDI music | Alias (.mid) | MIDI player | — | — | ✓ |
| `.m4b` | M4B audiobook | Alias (.m4a) | Sound | — | Apple Music, QuickTime | ✓ |
| `.m4r` | M4R ringtone | Alias (.m4a) | Sound | — | Apple Music, QuickTime | ✓ |
| `.mka` | Matroska audio | Bytes | Hex only | — | — | ✓ |
| `.dsf` | DSD audio (DSF) | Bytes | Hex only | — | — | ✓ |
| `.ac3` | Dolby AC-3 audio | Bytes | Hex only | — | — | ✓ |
| `.dts` | DTS audio | Bytes | Hex only | — | — | ✓ |
| `.xm` | FastTracker music module | Bytes | Hex only | — | — | ✓ |
| `.it` | Impulse Tracker module | Bytes | Hex only | — | — | ✓ |
| `.mod` | ProTracker music module | Bytes | Hex only | — | — | ✓ |
| `.s3m` | Scream Tracker module | Bytes | Hex only | — | — | ✓ |
| `.tak` | TAK audio | Bytes | Hex only | — | — | ✓ |
| `.tta` | TTA audio | Bytes | Hex only | — | — | ✓ |
| `.ofr` | OptimFROG audio | Bytes | Hex only | — | — | ✓ |
| `.voc` | Creative Voice audio | Bytes | Hex only | — | — | ✓ |
| `.awb` | AMR-WB audio | Bytes | Hex only | — | VLC, ffmpeg, Audacity | ✓ |
| `.eac3` | Dolby Digital Plus audio (E-AC-3) | Bytes | Hex only | — | VLC, ffmpeg, Kodi | ✓ |
| `.8svx` | Amiga 8SVX audio | Bytes | Hex only | — | VLC, SoX, ffmpeg | ✓ |
| `.rmid` | RIFF MIDI (RMID) | Bytes | MIDI player | — | VLC, Windows Media Player, timidity | ✓ |
| `.dff` | DSDIFF DSD audio (DFF) | Bytes | Hex only | — | foobar2000, VLC, JRiver Media Center | ✓ |
| `.shn` | Shorten audio (SHN) | Bytes | Hex only | — | ffmpeg, Shorten, xACT | ✓ |
| `.musicxml` | MusicXML score | Text | Text | Text | MuseScore, Finale, Sibelius | ✓ |
| `.adm` | Audio Definition Model (ADM) | Name only | Hex only | — | ffmpeg, Dolby tools, VS Code | — |
| `.mxl` | Compressed MusicXML (MXL) | Name only | Hex only | — | MuseScore, Finale, Sibelius | — |
| `.musx` | Finale notation (MUSX) | Name only | Hex only | — | Finale | — |
| `.sf2` | SoundFont 2 bank | Bytes | Hex only | — | Polyphone, FluidSynth, MuseScore | ✓ |
| `.aup3` | Audacity project (AUP3) | Name only | Hex only | — | Audacity | — |
| `.als` | Ableton Live set | Name only | Hex only | — | Ableton Live | — |
| `.flp` | FL Studio project | Name only | Hex only | — | FL Studio | — |
| `.ptx` | Pro Tools session | Name only | Hex only | — | Pro Tools | — |
| `.rpp` | REAPER project | Name only | Hex only | — | REAPER | — |

## Video (40)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.mp4` | MP4 video | Bytes | Video | — | VLC, FFmpeg, Adobe Premiere Pro | ✓ |
| `.mov` | QuickTime movie | Bytes | Video | — | QuickTime, Final Cut Pro | ✓ |
| `.mkv` | Matroska video | Bytes | Video | — | VLC, MKVToolNix | ✓ |
| `.webm` | WebM video | Bytes | Video | — | YouTube, FFmpeg, Chrome | ✓ |
| `.avi` | AVI video | Bytes | Video | — | VLC, Windows Media Player | ✓ |
| `.wmv` | WMV video | Bytes | Video | — | — | ✓ |
| `.flv` | Flash video (FLV) | Bytes | Video | — | Adobe Flash Player (deprecated) | ✓ |
| `.mpg` | MPEG video | Bytes | Video | — | — | ✓ |
| `.ts` | MPEG transport stream | Bytes | Hex only | — | — | ✓ |
| `.m2ts` | Blu-ray video stream | Bytes | Hex only | — | — | ✓ |
| `.3gp` | 3GP mobile video | Bytes | Video | — | VLC, QuickTime | ✓ |
| `.ogv` | Ogg Theora video | Bytes | Video | — | — | ✓ |
| `.rm` | RealMedia video | Bytes | Hex only | — | RealPlayer | ✓ |
| `.mxf` | MXF video | Bytes | Hex only | — | — | ✓ |
| `.asf` | Windows Media file (ASF) | Bytes | Hex only | — | — | ✓ |
| `.swf` | Flash movie (SWF) | Bytes | Hex only | — | — | ✓ |
| `.m4v` | MP4 video (M4V) | Alias (.mp4) | Video | — | QuickTime, iTunes | ✓ |
| `.weba` | WebM audio | Alias (.webm) | Video | — | YouTube, FFmpeg, Chrome | ✓ |
| `.3g2` | 3G2 mobile video | Alias (.3gp) | Video | — | VLC, QuickTime | ✓ |
| `.3gpp` | 3GPP mobile video | Alias (.3gp) | Video | — | VLC, QuickTime | ✓ |
| `.mpeg` | MPEG video | Alias (.mpg) | Video | — | — | ✓ |
| `.mpe` | MPEG video | Alias (.mpg) | Video | — | — | ✓ |
| `.rmvb` | RealMedia variable bitrate video | Alias (.rm) | Hex only | — | RealPlayer | ✓ |
| `.f4v` | Adobe F4V video | Bytes | Video | — | — | ✓ |
| `.vob` | DVD video (VOB) | Bytes | Video | — | — | ✓ |
| `.ogm` | Ogg media | Bytes | Hex only | — | — | ✓ |
| `.divx` | DivX video | Bytes | Hex only | — | — | ✓ |
| `.mts` | AVCHD video (MTS) | Bytes | Hex only | — | — | ✓ |
| `.m2v` | MPEG-2 elementary video | Bytes | Hex only | — | — | ✓ |
| `.wtv` | Windows TV recording | Bytes | Hex only | — | — | ✓ |
| `.ivf` | IVF video container | Bytes | Hex only | — | VLC, mpv, ffmpeg | ✓ |
| `.idx` | VobSub subtitle index | Text | Text | Text | VobSub, VLC, Subtitle Edit | ✓ |
| `.asx` | ASX playlist | Text | Text | Text | Windows Media Player, VLC | ✓ |
| `.nsv` | NSV video (Nullsoft) | Bytes | Hex only | — | VLC, Winamp | ✓ |
| `.smil` | SMIL multimedia (XML) | Text | Text | Text | Ambulant, web browsers, VS Code | ✓ |
| `.fla` | Adobe Animate project (FLA) | Name only | Hex only | — | Adobe Animate, Ruffle | — |
| `.dv` | DV video | Name only | Hex only | — | VLC, ffmpeg, Premiere Pro | — |
| `.braw` | Blackmagic RAW video | Name only | Hex only | — | DaVinci Resolve | — |
| `.bik` | Bink video | Name only | Hex only | — | Bink Video player, game tools | — |
| `.aaf` | AAF edit interchange file | Name only | Hex only | — | Avid Media Composer, DaVinci Resolve | — |

## 3D & CAD (39)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.glb` | glTF 3D model (GLB) | Bytes | Hex only | — | Babylon.js, Three.js | ✓ |
| `.gltf` | glTF 3D model (JSON) | Text | Hex only | — | Blender, Sketchfab | ✓ |
| `.obj` | Wavefront OBJ 3D model | Text | Hex only | — | Blender, Maya, 3ds Max | ✓ |
| `.stl` | STL 3D model | Text | Hex only | — | Cura, PrusaSlicer, Blender | ✓ |
| `.ply` | PLY 3D model | Text | Hex only | — | — | ✓ |
| `.3mf` | 3MF 3D print model | Bytes | ZIP list | Unpack ZIP | Ultimaker Cura, Microsoft 3D Builder | ✓ |
| `.fbx` | Autodesk FBX 3D scene | Bytes | Hex only | — | Autodesk FBX, Unity, Unreal Engine | ✓ |
| `.dae` | COLLADA 3D model | Text | Hex only | — | — | ✓ |
| `.3ds` | 3D Studio scene | Bytes | Hex only | — | — | ✓ |
| `.blend` | Blender project | Bytes | Hex only | — | Blender | ✓ |
| `.dwg` | AutoCAD drawing (DWG) | Bytes | Hex only | — | AutoCAD, DraftSight | ✓ |
| `.dxf` | DXF drawing | Text | Hex only | — | AutoCAD, LibreCAD, Fusion 360 | ✓ |
| `.step` | STEP CAD model | Text | Hex only | — | SolidWorks, CATIA, FreeCAD | ✓ |
| `.stp` | STEP CAD model | Text | Hex only | — | — | ✓ |
| `.igs` | IGES CAD model | Text | Hex only | — | — | ✓ |
| `.iges` | IGES CAD model | Text | Hex only | — | SolidWorks, AutoCAD, Rhino | ✓ |
| `.skp` | SketchUp model | Name only | Hex only | — | SketchUp (Trimble) | — |
| `.max` | 3ds Max scene | Name only | Hex only | — | Autodesk 3ds Max | — |
| `.c4d` | Cinema 4D scene | Name only | Hex only | — | Maxon Cinema 4D | — |
| `.usd` | Universal Scene Description | Bytes | Hex only | — | — | ✓ |
| `.usdz` | USDZ AR model | Bytes | ZIP list | Unpack ZIP | — | ✓ |
| `.x3d` | X3D scene | Text | Hex only | — | X3DOM, FreeWRL | ✓ |
| `.vrml` | VRML scene | Text | Hex only | — | — | ✓ |
| `.wrl` | VRML scene | Text | Hex only | — | — | ✓ |
| `.lwo` | LightWave object | Bytes | Hex only | — | — | ✓ |
| `.e57` | E57 point cloud | Bytes | Hex only | — | CloudCompare, Leica Cyclone, MeshLab | ✓ |
| `.las` | LAS point cloud | Bytes | Hex only | — | CloudCompare, QGIS, LAStools | ✓ |
| `.u3d` | Universal 3D model (U3D) | Bytes | Hex only | — | Adobe Acrobat 3D, MeshLab | ✓ |
| `.vrm` | VRM 3D avatar | Bytes | Hex only | — | VRoid Studio, Blender, Unity | ✓ |
| `.3dm` | Rhino 3D model | Name only | Hex only | — | Rhinoceros, Blender | — |
| `.3dxml` | CATIA 3DXML model | Name only | Hex only | — | CATIA, 3DEXPERIENCE | — |
| `.brep` | Open CASCADE shape (BREP) | Name only | Hex only | — | FreeCAD, OpenCascade | — |
| `.amf` | Additive Manufacturing Format (AMF) | Name only | Hex only | — | Ultimaker Cura, Microsoft 3D Builder | — |
| `.fcstd` | FreeCAD document | Name only | Hex only | — | FreeCAD | — |
| `.catpart` | CATIA V5 part | Name only | Hex only | — | CATIA | — |
| `.dgn` | MicroStation design | Name only | Hex only | — | MicroStation, ODA Viewer | — |
| `.dwf` | Autodesk Design Web Format (DWF) | Name only | Hex only | — | Autodesk Viewer, AutoCAD, Revit | — |
| `.abc` | Alembic 3D scene | Name only | Hex only | — | Maya, Blender, Houdini | — |
| `.uasset` | Unreal Engine asset | Name only | Hex only | — | Unreal Engine | — |

## Fonts (16)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.ttf` | TrueType font | Bytes | Font | — | Windows, macOS, Linux, Adobe Fonts | ✓ |
| `.otf` | OpenType font | Bytes | Font | — | Adobe Fonts, Microsoft Fonts | ✓ |
| `.woff` | WOFF web font | Bytes | Font | — | CSS @font-face, Google Fonts | ✓ |
| `.woff2` | WOFF2 web font | Bytes | Font | — | Google Fonts, CSS @font-face | ✓ |
| `.ttc` | TrueType collection | Bytes | Font | — | — | ✓ |
| `.otc` | OpenType collection | Alias (.ttc) | Font | — | — | ✓ |
| `.eot` | EOT font | Bytes | Hex only | — | Microsoft Edge, Internet Explorer | ✓ |
| `.pfb` | Type 1 font | Bytes | Hex only | — | Adobe Type Manager, LaTeX | ✓ |
| `.pfa` | Type 1 ASCII font | Bytes | Text | Text | — | ✓ |
| `.pfm` | Type 1 font metrics | Name only | Hex only | — | FontForge, Windows apps with Type 1 fonts | — |
| `.afm` | Type 1 font metrics (AFM) | Text | Text | Text | — | ✓ |
| `.bdf` | BDF bitmap font | Text | Text | Text | X Window System, GNU Unifont | ✓ |
| `.pcf` | PCF bitmap font | Bytes | Hex only | — | — | ✓ |
| `.fon` | Windows bitmap font | Bytes | Hex only | — | — | ✓ |
| `.fnt` | Bitmap font | Bytes | Hex only | — | Windows Font Viewer | ✓ |
| `.sfd` | FontForge source | Text | Text | Text | FontForge | ✓ |

## Programs (34)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.exe` | Windows program | Bytes | Hex only | — | Visual Studio, MinGW, Wine | ✓ |
| `.dll` | Windows DLL | Bytes | Hex only | — | Windows API, MSVC, MinGW | ✓ |
| `.elf` | ELF program | Bytes | Hex only | — | GCC, GDB, objdump | ✓ |
| `.so` | ELF shared library | Bytes | Hex only | — | GCC, Clang, ELF binaries | ✓ |
| `.macho` | macOS program (Mach-O) | Bytes | Hex only | — | — | ✓ |
| `.class` | Java class file | Bytes | Hex only | — | javac, JVM | ✓ |
| `.wasm` | WebAssembly module | Bytes | Hex only | — | Emscripten, WebAssembly Runtime | ✓ |
| `.dex` | Android DEX | Bytes | Hex only | — | dx, Android SDK | ✓ |
| `.luac` | Lua bytecode | Bytes | Hex only | — | — | ✓ |
| `.dylib` | macOS library (dylib) | Alias (.macho) | Hex only | — | Xcode, macOS Terminal | ✓ |
| `.com` | DOS program (COM) | Name only | Hex only | — | DOSBox (DOS emulator) | — |
| `.msi` | Windows installer (MSI) | Bytes | Hex only | — | Windows Installer | ✓ |
| `.sys` | Windows system driver | Bytes | Hex only | — | — | ✓ |
| `.appimage` | Linux AppImage | Bytes | Hex only | — | AppImageLauncher | ✓ |
| `.ko` | Linux kernel module | Bytes | Hex only | — | — | ✓ |
| `.o` | Compiled object file | Bytes | Hex only | — | GCC, Clang, MSVC | ✓ |
| `.pyc` | Python bytecode | Bytes | Hex only | — | — | ✓ |
| `.scr` | Windows screensaver | Bytes | Hex only | — | — | ✓ |
| `.ocx` | ActiveX control | Bytes | Hex only | — | — | ✓ |
| `.drv` | Windows driver | Bytes | Hex only | — | — | ✓ |
| `.efi` | EFI firmware program | Bytes | Hex only | — | UEFI firmware updates | ✓ |
| `.rom` | Firmware ROM | Name only | Hex only | — | A device or console emulator (for example MAME) | — |
| `.nes` | NES ROM image (iNES) | Bytes | Hex only | — | FCEUX, Mesen, RetroArch | ✓ |
| `.z64` | Nintendo 64 ROM (z64) | Bytes | Hex only | — | Mupen64Plus, Project64, RetroArch | ✓ |
| `.v64` | Nintendo 64 ROM (v64) | Bytes | Hex only | — | Mupen64Plus, Project64, RetroArch | ✓ |
| `.n64` | Nintendo 64 ROM (n64) | Bytes | Hex only | — | Mupen64Plus, Project64, RetroArch | ✓ |
| `.gba` | Game Boy Advance ROM | Bytes | Hex only | — | mGBA, VisualBoyAdvance, RetroArch | ✓ |
| `.nib` | Interface Builder resources (NIB) | Bytes | Hex only | — | Xcode, Interface Builder | ✓ |
| `.tlb` | OLE type library (TLB) | Bytes | Hex only | — | Visual Studio, oleview | ✓ |
| `.shs` | Shell Scrap Object (SHS) | Bytes | Hex only | — | Windows (legacy shell scrap) | ✓ |
| `.mui` | Windows multi-language resource (MUI) | Name only | Hex only | — | Windows | — |
| `.gadget` | Windows Sidebar gadget | Name only | Hex only | — | Windows Sidebar (legacy) | — |
| `.msc` | Microsoft Management Console console (MSC) | Name only | Hex only | — | Windows Management Console (mmc.exe) | — |
| `.vxd` | Windows virtual device driver (VXD) | Name only | Hex only | — | Windows 9x | — |

## Disks (29)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.iso` | ISO disk image | Bytes | Hex only | — | Rufus, VirtualBox | ✓ |
| `.dmg` | Apple disk image (DMG) | Bytes | Hex only | — | Disk Utility, TransMac | ✓ |
| `.vhd` | Virtual hard disk (VHD) | Bytes | Hex only | — | Hyper-V, VirtualBox | ✓ |
| `.vhdx` | Virtual hard disk (VHDX) | Bytes | Hex only | — | Hyper-V | ✓ |
| `.vmdk` | VMware disk | Bytes | Hex only | — | VMware Workstation, ESXi | ✓ |
| `.qcow2` | QEMU disk image | Bytes | Hex only | — | QEMU, OpenStack | ✓ |
| `.vdi` | VirtualBox disk image | Bytes | Hex only | — | VirtualBox | ✓ |
| `.img` | Disk image | Name only | Hex only | — | 7-Zip, balenaEtcher, Win32 Disk Imager | — |
| `.raw` | RAW disk or data image | Name only | Hex only | — | 7-Zip, WinHex, camera RAW apps | — |
| `.ima` | Floppy or disk image | Name only | Hex only | — | WinImage, 7-Zip, DOSBox | — |
| `.vmx` | VMware virtual machine settings | Text | Text | Text | — | ✓ |
| `.vmem` | Virtual machine memory file | Name only | Hex only | — | VMware Workstation or Player (with its .vmx file) | — |
| `.e01` | EnCase disk image (E01) | Bytes | Hex only | — | — | ✓ |
| `.aff` | Advanced Forensic Format image | Bytes | Hex only | — | — | ✓ |
| `.hdd` | Parallels virtual disk | Name only | Hex only | — | Parallels Desktop (macOS) | — |
| `.toast` | Toast disc image | Name only | Hex only | — | Roxio Toast (macOS) | — |
| `.nrg` | Nero disc image | Bytes | Hex only | — | Nero Burning ROM | ✓ |
| `.adf` | Amiga disk image (ADF) | Bytes | Hex only | — | WinUAE, FS-UAE, ADF Opus | ✓ |
| `.chd` | MAME compressed disk image (CHD) | Bytes | Hex only | — | MAME, RetroArch | ✓ |
| `.cso` | Compressed ISO image (CSO) | Bytes | Hex only | — | PPSSPP, PSP ISO Compressor | ✓ |
| `.ccd` | CloneCD control file | Text | Text | Text | CloneCD, ImgBurn, Virtual CloneDrive | ✓ |
| `.ipf` | CAPS IPF disk image (IPF) | Bytes | Hex only | — | WinUAE, FS-UAE, CAPS library | ✓ |
| `.2mg` | Apple II 2IMG disk image | Bytes | Hex only | — | AppleWin, CiderPress II, GSplus | ✓ |
| `.tzx` | ZX Spectrum tape image (TZX) | Bytes | Hex only | — | Fuse, Spectaculator, ZX Spin | ✓ |
| `.mds` | Alcohol disc description (MDS) | Text | Text | Text | Alcohol 120%, Daemon Tools, WinCDEmu | ✓ |
| `.qcow` | QEMU QCOW disk image (v1) | Bytes | Hex only | — | QEMU, virt-manager | ✓ |
| `.woz` | WOZ disk image | Bytes | Hex only | — | Apple II emulators (MAME, AppleWin), FluxEngine | ✓ |
| `.a2r` | Apple II flux image (A2R) | Bytes | Hex only | — | Apple II emulators (MAME, AppleWin), FluxEngine | ✓ |
| `.cue` | CUE sheet (disc image list) | Text | Text | Text | CDRWIN, ImgBurn, UltraISO | ✓ |

## Email & contacts (12)

| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| `.eml` | Email message (EML) | Text | Document | Text | — | ✓ |
| `.msg` | Outlook message (MSG) | Bytes | Text | Text | — | ✓ |
| `.vcf` | vCard contact | Text | Document | Text | — | ✓ |
| `.ics` | iCalendar events | Text | Document | Text | — | ✓ |
| `.pst` | Outlook data file (PST) | Bytes | Hex only | — | Microsoft Outlook | ✓ |
| `.ost` | Outlook offline data (OST) | Bytes | Hex only | — | Microsoft Outlook | ✓ |
| `.emlx` | Apple Mail message (EMLX) | Alias (.eml) | Text | Text | Apple Mail, text editors | ✓ |
| `.vcard` | vCard contact (VCARD) | Alias (.vcf) | Text | Text | Contacts apps, text editors | ✓ |
| `.mab` | Mozilla address book (MAB) | Text | Text | Text | Thunderbird, SeaMonkey | ✓ |
| `.oft` | Outlook template (OFT) | Bytes | Text | Text | Microsoft Outlook | ✓ |
| `.mbox` | Mailbox file (mbox) | Alias (.eml) | Text | Text | — | ✓ |
| `.ldif` | LDIF directory data | Text | Text | Text | — | ✓ |
