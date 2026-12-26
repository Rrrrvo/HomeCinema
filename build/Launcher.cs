// Окно запуска: распаковывает кинотеатр рядом с exe, запускает сервер и закрывает его вместе с окном.
// Собирается компилятором C# из состава Windows, поэтому синтаксис намеренно старый (C# 5).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Домашний кинотеатр")]
[assembly: AssemblyProduct("Домашний кинотеатр")]

static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main(string[] args)
    {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        bool first;
        using (var mutex = new Mutex(true, "HomeCinemaLauncher" + Environment.GetEnvironmentVariable("PORT"), out first))
        {
            if (!first && Array.IndexOf(args, "--updated") >= 0)
            {
                // Старая версия после обновления ещё закрывается.
                try { first = mutex.WaitOne(15000); } catch (AbandonedMutexException) { first = true; }
            }
            if (!first)
            {
                MessageBox.Show("Кинотеатр уже запущен. Найдите его окно на панели задач.", "Домашний кинотеатр");
                return;
            }
            var form = new MainForm();
            Application.Run(form);
            if (form.Updated)
            {
                mutex.ReleaseMutex();
                Updater.Restart();
            }
        }
    }
}

class MainForm : Form
{
    readonly Label title = new Label();
    readonly Label status = new Label();
    readonly ProgressBar progress = new ProgressBar();
    readonly TextBox log = new TextBox();
    readonly Button open = new Button();
    readonly Button quit = new Button();
    readonly Button update = new Button();
    readonly ChildJob job = new ChildJob();
    readonly ManualResetEvent checkedForUpdate = new ManualResetEvent(false);
    volatile Release release;
    public bool Updated;
    Process server;
    string hostUrl;
    bool closing;

    public MainForm()
    {
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Домашний кинотеатр " + Updater.Short(Updater.Current);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize = new Size(520, 330);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(27, 15, 18);
        ForeColor = Color.FromArgb(243, 232, 218);
        Font = new Font("Segoe UI", 10f);

        title.SetBounds(20, 16, 290, 36);
        title.Font = new Font("Georgia", 17f, FontStyle.Bold);
        title.Text = "Домашний кинотеатр";

        update.SetBounds(320, 18, 180, 32);
        Style(update, Color.FromArgb(240, 195, 122), Color.FromArgb(36, 21, 9));
        update.Visible = false;
        update.Click += delegate { OfferUpdate(); };

        status.SetBounds(20, 56, 480, 44);
        status.Text = "Запускаю…";

        progress.SetBounds(20, 106, 480, 12);

        log.SetBounds(20, 106, 480, 158);
        log.Multiline = true;
        log.ReadOnly = true;
        log.ScrollBars = ScrollBars.Vertical;
        log.BorderStyle = BorderStyle.FixedSingle;
        log.BackColor = Color.FromArgb(13, 8, 9);
        log.ForeColor = Color.FromArgb(184, 165, 150);
        log.Font = new Font("Segoe UI", 9f);
        log.TabStop = false;
        log.Visible = false;

        open.SetBounds(20, 280, 230, 36);
        open.Text = "Открыть зал";
        open.Enabled = false;
        Style(open, Color.FromArgb(240, 195, 122), Color.FromArgb(36, 21, 9));
        open.Click += delegate { if (hostUrl != null) OpenUrl(hostUrl); };

        quit.SetBounds(270, 280, 230, 36);
        quit.Text = "Закрыть кинотеатр";
        Style(quit, Color.FromArgb(58, 34, 38), ForeColor);
        quit.Click += delegate { Close(); };

        Controls.AddRange(new Control[] { title, update, status, progress, log, open, quit });
    }

    static void Style(Button b, Color back, Color fore)
    {
        b.FlatStyle = FlatStyle.Flat;
        b.FlatAppearance.BorderSize = 0;
        b.BackColor = back;
        b.ForeColor = fore;
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        InBackground(CheckUpdate);
        InBackground(Start);
    }

    static void InBackground(ThreadStart work)
    {
        var t = new Thread(work);
        t.IsBackground = true;
        t.Start();
    }

    void CheckUpdate()
    {
        try
        {
            release = Updater.Check();
            if (release != null) Ui(delegate { update.Text = "Обновить до " + Updater.Short(release.Version); update.Visible = true; });
        }
        catch (Exception ex) { Ui(delegate { log.AppendText("Не удалось проверить обновления: " + ex.Message + Environment.NewLine); }); }
        finally { checkedForUpdate.Set(); }
        Updater.CleanUp();
    }

    // Возвращает true, если пользователь согласился и обновление пошло.
    bool OfferUpdate()
    {
        var r = release;
        if (r == null || !update.Enabled) return false;
        bool running = server != null && !server.HasExited;
        string notes = r.Notes.Trim();
        if (notes.Length > 900) notes = notes.Substring(0, 900) + "…";
        string text = "Вышла версия " + Updater.Short(r.Version) + ", у вас " + Updater.Short(Updater.Current) + ". Обновить сейчас?"
            + (running ? "\n\nКинотеатр перезапустится, показ прервётся у всех." : "") + (notes.Length > 0 ? "\n\n" + notes : "");
        if (MessageBox.Show(this, text, "Обновление", MessageBoxButtons.YesNo, MessageBoxIcon.Information,
            running ? MessageBoxDefaultButton.Button2 : MessageBoxDefaultButton.Button1) != DialogResult.Yes) return false;
        update.Enabled = false;
        InBackground(delegate { ApplyUpdate(r); });
        return true;
    }

    // Пока файл качается, зал продолжает работать.
    void ApplyUpdate(Release r)
    {
        try
        {
            int shown = -1;
            Updater.Download(r, delegate(int p)
            {
                if (p == shown) return;
                shown = p;
                Ui(delegate { update.Text = "Скачиваю: " + p + "%"; if (server == null) { status.Text = "Скачиваю обновление…"; progress.Visible = true; progress.Value = Math.Min(100, p); } });
            }, delegate { return closing; });
            Ui(delegate
            {
                try { Updater.Swap(); Updated = true; Close(); }
                catch (Exception ex) { UpdateFailed(ex); }
            });
        }
        catch (Exception ex) { Ui(delegate { UpdateFailed(ex); }); }
    }

    void UpdateFailed(Exception ex)
    {
        update.Enabled = true;
        update.Text = "Обновить до " + Updater.Short(release.Version);
        MessageBox.Show(this, "Обновить не получилось: " + ex.Message + "\n\nКинотеатр останется прежним.", "Обновление", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        if (server == null) InBackground(delegate { RunHall(); });
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!Updated && e.CloseReason == CloseReason.UserClosing && server != null && !server.HasExited)
        {
            var answer = MessageBox.Show(this, "Закрыть кинотеатр? Показ прервётся у всех зрителей.", Text,
                MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes) { e.Cancel = true; return; }
        }
        closing = true;
        job.Dispose(); // вместе с сервером закрываются ссылка и подготовка фильма
        base.OnFormClosing(e);
    }

    void Ui(Action action)
    {
        if (closing) return;
        try { BeginInvoke(action); } catch (InvalidOperationException) { }
    }

    void Start()
    {
        // Об обновлении спрашиваем до открытия зала, чтобы не прерывать показ. Нет сети — не ждём.
        if (checkedForUpdate.WaitOne(3000) && release != null)
        {
            bool updating = false;
            try { Invoke((Action)delegate { updating = OfferUpdate(); }); } catch (InvalidOperationException) { return; }
            if (updating) return;
        }
        RunHall();
    }

    void RunHall()
    {
        try
        {
            string home = Unpack();
            Ui(delegate { progress.Visible = false; log.Visible = true; status.Text = "Запускаю зал…"; });
            RunServer(home);
        }
        catch (Exception ex)
        {
            Ui(delegate { progress.Visible = false; status.Text = "Не получилось запустить: " + ex.Message; });
        }
    }

    // Файлы лежат рядом с exe: там же хранятся подготовленные фильмы, и всё можно удалить одной папкой.
    string Unpack()
    {
        string home = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "Кинотеатр - файлы");
        var self = Assembly.GetExecutingAssembly();
        string version;
        using (var r = new StreamReader(self.GetManifestResourceStream("version"))) version = r.ReadToEnd().Trim();
        string marker = Path.Combine(home, "version.txt");
        if (File.Exists(marker) && File.ReadAllText(marker).Trim() == version) return home;

        Ui(delegate { status.Text = "Первый запуск: распаковываю файлы рядом с программой. Это займёт меньше минуты."; });
        try { Directory.CreateDirectory(home); }
        catch (UnauthorizedAccessException)
        {
            throw new Exception("в эту папку нельзя записывать. Переложите программу, например, на рабочий стол.");
        }
        if (File.Exists(marker)) File.Delete(marker);
        string root = Path.GetFullPath(home) + Path.DirectorySeparatorChar;
        using (var zip = new ZipArchive(self.GetManifestResourceStream("payload"), ZipArchiveMode.Read))
        {
            long total = 0, done = 0;
            foreach (var entry in zip.Entries) total += entry.Length;
            long free = new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace;
            if (free < total + 200000000L) throw new Exception("мало места на диске, нужно около " + (total / 1000000 + 200) + " МБ.");
            var buffer = new byte[1 << 20];
            foreach (var entry in zip.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase) || entry.Name.Length == 0) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (var input = entry.Open())
                using (var output = File.Create(target))
                {
                    int n;
                    while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        if (closing) return home;
                        output.Write(buffer, 0, n);
                        done += n;
                        int percent = (int)(done * 100 / Math.Max(1, total));
                        Ui(delegate { progress.Value = Math.Min(100, percent); });
                    }
                }
            }
        }
        File.WriteAllText(marker, version);
        return home;
    }

    void RunServer(string home)
    {
        if (closing) return;
        var info = new ProcessStartInfo(Path.Combine(home, "node.exe"), "server.js");
        info.WorkingDirectory = home;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = info.RedirectStandardError = true;
        info.StandardOutputEncoding = info.StandardErrorEncoding = Encoding.UTF8;
        server = new Process();
        server.StartInfo = info;
        server.EnableRaisingEvents = true;
        server.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { OnLine(e.Data); };
        server.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { OnLine(e.Data); };
        server.Exited += delegate
        {
            Ui(delegate { open.Enabled = false; status.Text = "Кинотеатр остановился. Причина ниже. Закройте окно и запустите программу снова."; });
        };
        server.Start();
        job.Add(server);
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();
    }

    void OnLine(string line)
    {
        if (string.IsNullOrWhiteSpace(line)) return;
        int at = line.IndexOf("http://localhost:", StringComparison.Ordinal);
        if (at >= 0 && line.Contains("#host="))
        {
            string url = line.Substring(at).Trim();
            Ui(delegate
            {
                hostUrl = url; // ключ ведущего в окне не показываем
                open.Enabled = true;
                status.Text = "Зал открыт в браузере (нужен Chrome или Edge). Не закрывайте это окно до конца фильма.";
            });
            return;
        }
        if (line.Contains("КИНОТЕАТР ЗАПУЩЕН") || line.Contains("Не закрывайте это окно")) return;
        Ui(delegate { log.AppendText(line.Trim() + Environment.NewLine); });
    }

    static void OpenUrl(string url)
    {
        var info = new ProcessStartInfo(url);
        info.UseShellExecute = true;
        Process.Start(info);
    }
}

// Windows сама завершит сервер и всё, что он запустил, даже если окно закроется аварийно.
sealed class ChildJob : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    struct Basic
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinSet, MaxSet;
        public uint ActiveLimit;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Extended
    {
        public Basic Info;
        public ulong Io1, Io2, Io3, Io4, Io5, Io6;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int type, ref Extended info, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    IntPtr handle;

    public ChildJob()
    {
        handle = CreateJobObject(IntPtr.Zero, null);
        var info = new Extended();
        info.Info.Flags = 0x2000; // KILL_ON_JOB_CLOSE
        SetInformationJobObject(handle, 9, ref info, Marshal.SizeOf(typeof(Extended)));
    }

    public void Add(Process p) { AssignProcessToJobObject(handle, p.Handle); }

    public void Dispose()
    {
        if (handle != IntPtr.Zero) CloseHandle(handle);
        handle = IntPtr.Zero;
    }
}
