#!/usr/bin/env python3
"""Sinh fixture .idml tối thiểu dùng ĐÚNG MỘT font (mặc định "Bebas Neue FAGF", chỉ có trong mock Google của gf_mock.py) để QA InDesign:
`open -a "Adobe InDesign 2027" fa-qa.idml` mở được (không cần osascript, không treo AppleEvent) và kích hoạt startup script (afterOpen).
Dùng: make_idml.py <ra.idml>"""
import zipfile, sys
out = sys.argv[1]
FAM, STY, PS = "Bebas Neue FAGF", "Regular", "BebasNeueFAGF-Regular"
NS = 'xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"'
HDR = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
files = {}
files["META-INF/container.xml"] = HDR + '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="designmap.xml" media-type="text/xml"/></rootfiles></container>'
files["designmap.xml"] = HDR + f'''<?aid style="50" type="document" readerVersion="6.0" featureSet="257" product="20.0(1)" ?>
<Document xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging" DOMVersion="20.0" Self="d" StoryList="u100" Name="fa-retry-qa" ZeroPoint="0 0" ActiveLayer="u0a1" CMYKProfile="U.S. Web Coated (SWOP) v2" RGBProfile="sRGB IEC61966-2.1" SolidColorIntent="UseColorSettings" AfterBlendingIntent="UseColorSettings" DefaultImageIntent="UseColorSettings" RGBPolicy="PreserveEmbeddedProfiles" CMYKPolicy="CombineValues" AccurateLABSpots="false">
<Language Self="Language/$ID/English%3a USA" Name="$ID/English: USA" SingleQuotes="&apos;&apos;" DoubleQuotes="&quot;&quot;" PrimaryLanguageName="$ID/English" SublanguageName="$ID/USA" Id="269" HyphenationVendor="Hyphenation_Proximity" SpellingVendor="Spelling_Proximity" />
<idPkg:Graphic src="Resources/Graphic.xml" />
<idPkg:Fonts src="Resources/Fonts.xml" />
<idPkg:Styles src="Resources/Styles.xml" />
<idPkg:Preferences src="Resources/Preferences.xml" />
<Layer Self="u0a1" Name="Layer 1" Visible="true" Locked="false" IgnoreWrap="false" ShowGuides="true" LockGuides="false" UI="true" Expendable="true" Printable="true"><Properties><LayerColor type="enumeration">LightBlue</LayerColor></Properties></Layer>
<idPkg:Tags src="XML/Tags.xml" />
<idPkg:MasterSpread src="MasterSpreads/MasterSpread_ub1.xml" />
<idPkg:Spread src="Spreads/Spread_ud1.xml" />
<idPkg:BackingStory src="XML/BackingStory.xml" />
<idPkg:Story src="Stories/Story_u100.xml" />
</Document>'''
files["Resources/Graphic.xml"] = HDR + f'''<idPkg:Graphic {NS} DOMVersion="20.0">
<Color Self="Color/Black" Model="Process" Space="CMYK" ColorValue="0 0 0 100" ColorOverride="Specialblack" ConvertToHsb="false" AlternateSpace="NoAlternateColor" AlternateColorValue="" Name="Black" ColorEditable="false" ColorRemovable="false" Visible="true" SwatchCreatorID="7937" SwatchColorGroupReference="u18ColorGroupSwatch3" />
<Color Self="Color/Paper" Model="Process" Space="CMYK" ColorValue="0 0 0 0" ColorOverride="Specialpaper" ConvertToHsb="false" AlternateSpace="NoAlternateColor" AlternateColorValue="" Name="Paper" ColorEditable="true" ColorRemovable="false" Visible="true" SwatchCreatorID="7937" SwatchColorGroupReference="u18ColorGroupSwatch2" />
<Ink Self="Ink/$ID/Process Black" Name="$ID/Process Black" Angle="45" ConvertToProcess="false" Frequency="70" NeutralDensity="1.7" PrintInk="true" TrapOrder="4" InkType="Normal" />
<StrokeStyle Self="StrokeStyle/$ID/Solid" Name="$ID/Solid" />
<Swatch Self="Swatch/None" Name="None" ColorEditable="false" ColorRemovable="false" Visible="true" SwatchCreatorID="7937" SwatchColorGroupReference="u18ColorGroupSwatch0" />
<ColorGroup Self="ColorGroup/[Root Color Group]" Name="[Root Color Group]" IsRootColorGroup="true"><ColorGroupSwatch Self="u18ColorGroupSwatch0" SwatchItemRef="Swatch/None" /><ColorGroupSwatch Self="u18ColorGroupSwatch2" SwatchItemRef="Color/Paper" /><ColorGroupSwatch Self="u18ColorGroupSwatch3" SwatchItemRef="Color/Black" /></ColorGroup>
</idPkg:Graphic>'''
files["Resources/Fonts.xml"] = HDR + f'''<idPkg:Fonts {NS} DOMVersion="20.0">
<FontFamily Self="di1" Name="{FAM}"><Font Self="di1i1" FontFamily="{FAM}" Name="{FAM}	{STY}" PostScriptName="{PS}" Status="NotInstalled" FontStyleName="{STY}" FontType="TrueType" WritingScript="0" FullName="{FAM} {STY}" FullNameNative="{FAM} {STY}" FontStyleNameNative="{STY}" PlatformName="$ID/" Version="" /></FontFamily>
</idPkg:Fonts>'''
files["Resources/Styles.xml"] = HDR + f'''<idPkg:Styles {NS} DOMVersion="20.0">
<RootCharacterStyleGroup Self="u76"><CharacterStyle Self="CharacterStyle/$ID/[No character style]" Imported="false" KeyboardShortcut="0 0" Name="$ID/[No character style]" /></RootCharacterStyleGroup>
<RootParagraphStyleGroup Self="u75"><ParagraphStyle Self="ParagraphStyle/$ID/[No paragraph style]" Name="$ID/[No paragraph style]" Imported="false" NextStyle="ParagraphStyle/$ID/[No paragraph style]" KeyboardShortcut="0 0" PointSize="12"><Properties><BasedOn type="string">$ID/[No style]</BasedOn><AppliedFont type="string">{FAM}</AppliedFont></Properties></ParagraphStyle><ParagraphStyle Self="ParagraphStyle/$ID/NormalParagraphStyle" Name="$ID/NormalParagraphStyle" Imported="false" KeyboardShortcut="0 0" FontStyle="{STY}" PointSize="24"><Properties><BasedOn type="string">$ID/[No paragraph style]</BasedOn><AppliedFont type="string">{FAM}</AppliedFont></Properties></ParagraphStyle></RootParagraphStyleGroup>
<RootCellStyleGroup Self="u73"><CellStyle Self="CellStyle/$ID/[None]" AppliedParagraphStyle="ParagraphStyle/$ID/[No paragraph style]" Name="$ID/[None]" /></RootCellStyleGroup>
<RootTableStyleGroup Self="u74"><TableStyle Self="TableStyle/$ID/[No table style]" Name="$ID/[No table style]" /><TableStyle Self="TableStyle/$ID/[Basic Table]" Name="$ID/[Basic Table]" /></RootTableStyleGroup>
<RootObjectStyleGroup Self="u77"><ObjectStyle Self="ObjectStyle/$ID/[None]" Name="$ID/[None]" /></RootObjectStyleGroup>
</idPkg:Styles>'''
files["Resources/Preferences.xml"] = HDR + f'''<idPkg:Preferences {NS} DOMVersion="20.0">
<DocumentPreference PageHeight="792" PageWidth="612" PagesPerDocument="1" FacingPages="false" DocumentBleedTopOffset="0" DocumentBleedBottomOffset="0" DocumentBleedInsideOrLeftOffset="0" DocumentBleedOutsideOrRightOffset="0" DocumentBleedUniformSize="true" SlugTopOffset="0" SlugBottomOffset="0" SlugInsideOrLeftOffset="0" SlugRightOrOutsideOffset="0" DocumentSlugUniformSize="false" PreserveLayoutWhenShuffling="true" AllowPageShuffle="true" OverprintBlack="true" ColumnGuideLocked="true" MasterTextFrame="false" SnippetImportUOM="Points" />
<TextDefault AppliedLanguage="$ID/English: USA" FontStyle="{STY}" PointSize="24" Leading="Auto"><Properties><AppliedFont type="string">{FAM}</AppliedFont></Properties></TextDefault>
</idPkg:Preferences>'''
files["XML/Tags.xml"] = HDR + f'<idPkg:Tags {NS} DOMVersion="20.0"><XMLTag Self="XMLTag/Root" Name="Root"><Properties><TagColor type="enumeration">LightBlue</TagColor></Properties></XMLTag></idPkg:Tags>'
files["XML/BackingStory.xml"] = HDR + f'<idPkg:BackingStory {NS} DOMVersion="20.0"><XmlStory Self="u200" AppliedTOCStyle="n" TrackChanges="false" StoryTitle="$ID/" AppliedNamedGrid="n"><StoryPreference OpticalMarginAlignment="false" OpticalMarginSize="12" FrameType="TextFrameType" StoryOrientation="Horizontal" StoryDirection="LeftToRightDirection" /><InCopyExportOption IncludeGraphicProxies="true" IncludeAllResources="false" /><XMLElement Self="u201" MarkupTag="XMLTag/Root" XMLContent="u200" /></XmlStory></idPkg:BackingStory>'
files["MasterSpreads/MasterSpread_ub1.xml"] = HDR + f'''<idPkg:MasterSpread {NS} DOMVersion="20.0"><MasterSpread Self="ub1" Name="A-Master" NamePrefix="A" BaseName="Master" ShowMasterItems="true" PageCount="1" OverriddenPageItemProps="" PageTransitionType="None" PageTransitionDirection="NotApplicable" PageTransitionDuration="Medium" ItemTransform="1 0 0 1 0 0"><Page Self="ub2" GeometricBounds="0 0 792 612" ItemTransform="1 0 0 1 0 0" Name="A" AppliedMaster="n" OverrideList="" TabOrder="" GridStartingPoint="TopOutside" UseMasterGrid="true"><Properties><Descriptor type="list"><ListItem type="string"></ListItem><ListItem type="enumeration">Arabic</ListItem><ListItem type="boolean">true</ListItem><ListItem type="string"></ListItem></Descriptor></Properties><MarginPreference ColumnCount="1" ColumnGutter="12" Top="36" Bottom="36" Left="36" Right="36" ColumnDirection="Horizontal" ColumnsPositions="0 540" /></Page></MasterSpread></idPkg:MasterSpread>'''
files["Spreads/Spread_ud1.xml"] = HDR + f'''<idPkg:Spread {NS} DOMVersion="20.0"><Spread Self="ud1" PageTransitionType="None" PageTransitionDirection="NotApplicable" PageTransitionDuration="Medium" ShowMasterItems="true" PageCount="1" BindingLocation="0" AllowPageShuffle="true" ItemTransform="1 0 0 1 0 0" FlattenerOverride="Default"><FlattenerPreference LineArtAndTextResolution="300" GradientAndMeshResolution="150" ClipComplexRegions="false" ConvertAllStrokesToOutlines="false" ConvertAllTextToOutlines="false" /><Page Self="ud2" GeometricBounds="0 0 792 612" ItemTransform="1 0 0 1 0 -396" Name="1" AppliedMaster="ub1" OverrideList="" TabOrder="" GridStartingPoint="TopOutside" UseMasterGrid="true"><MarginPreference ColumnCount="1" ColumnGutter="12" Top="36" Bottom="36" Left="36" Right="36" ColumnDirection="Horizontal" ColumnsPositions="0 540" /></Page><TextFrame Self="ud3" ParentStory="u100" PreviousTextFrame="n" NextTextFrame="n" ContentType="TextType" OverriddenPageItemProps="" Visible="true" Name="$ID/" ItemLayer="u0a1" Locked="false" LockState="None" ItemTransform="1 0 0 1 0 -396" FillColor="Swatch/None" StrokeColor="Swatch/None"><Properties><PathGeometry><GeometryPathType PathOpen="false"><PathPointArray><PathPointType Anchor="36 36" LeftDirection="36 36" RightDirection="36 36" /><PathPointType Anchor="36 360" LeftDirection="36 360" RightDirection="36 360" /><PathPointType Anchor="576 360" LeftDirection="576 360" RightDirection="576 360" /><PathPointType Anchor="576 36" LeftDirection="576 36" RightDirection="576 36" /></PathPointArray></GeometryPathType></PathGeometry></Properties><TextFramePreference TextColumnCount="1" TextColumnGutter="12" /></TextFrame></Spread></idPkg:Spread>'''
files["Stories/Story_u100.xml"] = HDR + f'''<idPkg:Story {NS} DOMVersion="20.0"><Story Self="u100" AppliedTOCStyle="n" TrackChanges="false" StoryTitle="$ID/" AppliedNamedGrid="n"><StoryPreference OpticalMarginAlignment="false" OpticalMarginSize="12" FrameType="TextFrameType" StoryOrientation="Horizontal" StoryDirection="LeftToRightDirection" /><InCopyExportOption IncludeGraphicProxies="true" IncludeAllResources="false" /><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/$ID/NormalParagraphStyle"><CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]" FontStyle="{STY}" PointSize="36"><Properties><AppliedFont type="string">{FAM}</AppliedFont></Properties><Content>Font Atlas retry QA</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>'''
with zipfile.ZipFile(out, "w") as z:
    z.writestr(zipfile.ZipInfo("mimetype"), "application/vnd.adobe.indesign-idml-package", compress_type=zipfile.ZIP_STORED)
    for k, v in files.items():
        z.writestr(k, v, compress_type=zipfile.ZIP_DEFLATED)
print("ok", out)
