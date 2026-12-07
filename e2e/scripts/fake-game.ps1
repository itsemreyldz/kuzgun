# A borderless window covering the primary screen, standing in for a full-screen game.
# Prints whether it got the foreground, then stays until a line arrives on stdin (or 15 s).
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Kz -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);
'@

$form = New-Object System.Windows.Forms.Form
$form.Text = 'KUZGUN test: fake game'
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$form.BackColor = [System.Drawing.Color]::Black
$form.TopMost = $true

# Console.In reads synchronously even through ReadLineAsync; wrap the raw stream instead.
$quit = (New-Object System.IO.StreamReader([System.Console]::OpenStandardInput())).ReadLineAsync()
$ticks = 0
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 200
$timer.Add_Tick({
    $script:ticks++
    if ($script:ticks -eq 3) {
        [System.Console]::Out.WriteLine("FOREGROUND=$([Kz.Win]::GetForegroundWindow() -eq $form.Handle)")
        [System.Console]::Out.Flush()
    }
    if ($quit.IsCompleted -or $script:ticks -gt 75) { $form.Close() }
})
$form.Add_Shown({
    # A synthetic Alt press lets this process take the foreground.
    [Kz.Win]::keybd_event(0x12, 0, 0, [System.UIntPtr]::Zero)
    [Kz.Win]::SetForegroundWindow($form.Handle) | Out-Null
    [Kz.Win]::keybd_event(0x12, 0, 2, [System.UIntPtr]::Zero)
    $form.Activate()
    $timer.Start()
})
[System.Windows.Forms.Application]::Run($form)
