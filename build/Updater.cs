// Обновление через GitHub Releases: ищет выпуск новее, скачивает exe, сверяет его
// контрольную сумму с указанной на GitHub и ставит на место старого.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

class Release
{
    public Version Version;
    public string Notes, Url, Sha256;
    public long Size;
}

static class Updater
{
    const string Repo = "Rrrrvo/HomeCinema";
    static readonly string TestApi = Environment.GetEnvironmentVariable("CINEMA_UPDATE_API"); // только для проверки сборки

    public static readonly Version Current = Assembly.GetExecutingAssembly().GetName().Version;
    static readonly string Exe = Application.ExecutablePath;
    static readonly string NewExe = Exe + ".new";
    static readonly string OldExe = Path.ChangeExtension(Exe, ".old.exe");

    public static string Short(Version v) { return v.Major + "." + v.Minor + "." + Math.Max(0, v.Build); }

    static HttpWebRequest Request(string url)
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        var r = (HttpWebRequest)WebRequest.Create(url);
        r.UserAgent = "HomeCinema-updater";
        r.Timeout = 8000;
        r.ReadWriteTimeout = 30000;
        return r;
    }

    // Возвращает null, если обновлять не на что.
    public static Release Check()
    {
        string json;
        var request = Request(TestApi ?? "https://api.github.com/repos/" + Repo + "/releases/latest");
        request.Accept = "application/vnd.github+json";
        try
        {
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) json = reader.ReadToEnd();
        }
        catch (WebException e)
        {
            var http = e.Response as HttpWebResponse;
            if (http != null && http.StatusCode == HttpStatusCode.NotFound) return null; // выпусков пока нет
            throw;
        }
        var data = (Dictionary<string, object>)new JavaScriptSerializer().DeserializeObject(json);
        Version version;
        if (!Version.TryParse(Convert.ToString(data["tag_name"]).TrimStart('v', 'V'), out version)) return null;
        version = new Version(version.Major, version.Minor, Math.Max(0, version.Build), 0);
        if (version <= Current) return null;
        foreach (Dictionary<string, object> asset in (object[])data["assets"])
        {
            string url = Convert.ToString(asset["browser_download_url"]);
            object digest;
            asset.TryGetValue("digest", out digest);
            string sum = Convert.ToString(digest);
            if (!url.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !sum.StartsWith("sha256:")) continue;
            if (TestApi == null && !url.StartsWith("https://github.com/" + Repo + "/releases/download/", StringComparison.OrdinalIgnoreCase)) continue;
            return new Release { Version = version, Notes = Convert.ToString(data["body"]), Url = url, Sha256 = sum.Substring(7), Size = Convert.ToInt64(asset["size"]) };
        }
        return null;
    }

    public static void Download(Release release, Action<int> progress, Func<bool> cancelled)
    {
        try
        {
            string sum;
            using (var response = Request(release.Url).GetResponse())
            using (var input = response.GetResponseStream())
            using (var output = File.Create(NewExe))
            using (var sha = SHA256.Create())
            {
                var buffer = new byte[1 << 17];
                long done = 0;
                int n;
                while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    if (cancelled()) throw new OperationCanceledException();
                    output.Write(buffer, 0, n);
                    sha.TransformBlock(buffer, 0, n, null, 0);
                    done += n;
                    if (done > release.Size) break;
                    progress((int)(done * 100 / Math.Max(1, release.Size)));
                }
                sha.TransformFinalBlock(buffer, 0, 0);
                sum = BitConverter.ToString(sha.Hash).Replace("-", "");
            }
            if (!sum.Equals(release.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new Exception("файл скачался с ошибкой, контрольная сумма не совпала.");
        }
        catch { TryDelete(NewExe); throw; }
    }

    // Работающую программу Windows не даёт удалить, но даёт переименовать.
    public static void Swap()
    {
        TryDelete(OldExe);
        File.Move(Exe, OldExe);
        try { File.Move(NewExe, Exe); }
        catch { File.Move(OldExe, Exe); throw; }
    }

    public static void Restart()
    {
        var info = new ProcessStartInfo(Exe, "--updated");
        info.UseShellExecute = false;
        info.WorkingDirectory = Path.GetDirectoryName(Exe);
        Process.Start(info);
    }

    public static void CleanUp()
    {
        TryDelete(OldExe);
        TryDelete(NewExe);
    }

    static void TryDelete(string file)
    {
        try { File.Delete(file); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
