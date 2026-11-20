using System.IO.Compression;
using System.Xml.Linq;

namespace Shelf.Server.Tests;

public class LogicTests
{
    [Fact]
    public void NaturalSortOrdersNumbersNumerically()
    {
        var sorted = ComicArchive.SortPages(["p10.jpg", "p2.jpg", "P1.jpg", "p02a.jpg", "notes.txt", "__MACOSX/p0.jpg", ".hidden.jpg", "sub/p3.png"]);
        Assert.Equal(["P1.jpg", "p2.jpg", "p02a.jpg", "p10.jpg", "sub/p3.png"], sorted);
    }

    [Fact]
    public void NaturalComparerHandlesLeadingZerosAndPrefixes()
    {
        Assert.True(NaturalComparer.Instance.Compare("a001", "a2") < 0);
        Assert.True(NaturalComparer.Instance.Compare("a", "a1") < 0);
        Assert.Equal(0, NaturalComparer.Instance.Compare("ABC", "abc"));
    }

    [Fact]
    public void CbzListsSortedImagesAndExtractsBytes()
    {
        var dir = Directory.CreateTempSubdirectory("shelf-cbz-").FullName;
        try
        {
            var path = Path.Combine(dir, "x.cbz");
            Fixtures.Zip(path, ("10.png", Fixtures.Page("ten")), ("2.png", Fixtures.Page("two")), ("1.png", Fixtures.Page("one")),
                ("readme.txt", [1, 2, 3]));
            var names = ComicArchive.ListPages(path, "cbz");
            Assert.Equal(["1.png", "2.png", "10.png"], names);
            Assert.Equal(Fixtures.Page("two"), ComicArchive.ReadPage(path, "cbz", "2.png"));
            Assert.Equal("image/png", ComicArchive.ContentType("2.png"));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public void EpubCoverFoundViaMetaAndViaProperty()
    {
        var dir = Directory.CreateTempSubdirectory("shelf-epub-").FullName;
        try
        {
            var a = Path.Combine(dir, "a.epub");
            Fixtures.Epub(a);
            Assert.Equal(Fixtures.Page("epub-cover"), EpubCover.Extract(a));

            var b = Path.Combine(dir, "b.epub");
            Fixtures.Epub(b, Fixtures.OpfWithProperty, "OEBPS/content.opf", "art/front cover.png");
            Assert.Equal(Fixtures.Page("epub-cover"), EpubCover.Extract(b));

            var c = Path.Combine(dir, "c.epub");
            Fixtures.Epub(c, coverEntry: null);
            Assert.Null(EpubCover.Extract(c));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public void EpubHrefResolution()
    {
        Assert.Equal("OEBPS/images/c.jpg", EpubCover.ResolveHref("OEBPS/content.opf", "images/c.jpg"));
        Assert.Equal("art/front cover.png", EpubCover.ResolveHref("OEBPS/content.opf", "../art/front%20cover.png"));
        Assert.Equal("c.jpg", EpubCover.ResolveHref("content.opf", "c.jpg#frag"));
        Assert.Equal("c.jpg", EpubCover.FindCoverHref(XDocument.Parse("""<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="x" href="c.jpg" properties="svg cover-image"/></manifest></package>""")));
    }

    [Theory]
    [InlineData("SUCCESS", 5, 5, "success")]
    [InlineData("FAILURE", 1, 5, "failure")]
    [InlineData("IDLE", 0, 0, "pending")]
    [InlineData("RESTORING_MANGA", 2, 4, "running")]
    [InlineData("RESTORING_CATEGORIES", 0, 0, "running")]
    public void RestoreStatusMapping(string state, int done, int total, string expected)
    {
        Assert.Equal(expected, Suwayomi.MapRestoreStatus(state, done, total).State);
    }

    [Fact]
    public void RestoreStatusProgressIsFractionOfManga()
    {
        var s = Suwayomi.MapRestoreStatus("RESTORING_MANGA", 1, 4);
        Assert.Equal(0.25, s.Progress);
        Assert.Contains("1/4", s.Message);
        Assert.Null(Suwayomi.MapRestoreStatus("RESTORING_CATEGORIES", 0, 0).Progress);
        Assert.Equal(1, Suwayomi.MapRestoreStatus("SUCCESS", 0, 0).Progress);
    }

    [Theory]
    [InlineData("..", "a.pdf")]
    [InlineData("../x", "a.pdf")]
    [InlineData("a/../../x", "a.pdf")]
    [InlineData("a\\..\\..\\x", "a.pdf")]
    [InlineData("C:\\temp", "a.pdf")]
    [InlineData("", "a.exe")]
    [InlineData("", "")]
    [InlineData("", "..pdf")]
    [InlineData("", ".hidden.pdf")]
    public void UnsafePathsAreRejected(string folder, string name)
    {
        Assert.Null(SafePath.Combine(Path.GetTempPath(), folder, name));
    }

    [Fact]
    public void SafePathKeepsResultInsideRootAndStripsDirsFromNames()
    {
        var root = Path.GetFullPath(Path.Combine(Path.GetTempPath(), "shelf-root"));
        Assert.Equal(Path.Combine(root, "Manga", "One Piece", "v1.cbz"), SafePath.Combine(root, "/Manga/./One Piece/", "v1.cbz"));
        Assert.Equal(Path.Combine(root, "evil.pdf"), SafePath.Combine(root, null, "../../evil.pdf"));
        Assert.Equal("Manga/One Piece", SafePath.Folder("Manga\\One Piece"));
    }

    [Fact]
    public void BookIdIsStableAndSeparatorAgnostic()
    {
        Assert.Equal(Library.IdFor("a/b.cbz"), Library.IdFor("a\\b.cbz"));
        Assert.NotEqual(Library.IdFor("a/b.cbz"), Library.IdFor("a/c.cbz"));
        Assert.Equal(16, Library.IdFor("x.pdf").Length);
    }

    [Fact]
    public void ImageSniffRecognisesFormats()
    {
        Assert.Equal("image/png", ImageSniff.ContentType(Fixtures.Png));
        Assert.Equal("image/jpeg", ImageSniff.ContentType([0xFF, 0xD8, 0xFF, 0xE0]));
        Assert.Null(ImageSniff.ContentType("<html>"u8));
    }
}
