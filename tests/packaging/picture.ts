// Takes a picture of the whole screen on Windows and macOS, and reads it.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export interface Picture {
  width: number;
  height: number;
  /** Red, green and blue at a place. */
  at(x: number, y: number): [number, number, number];
}

/** Takes its time on a slow machine, above all the first time. */
const powershell = (script: string, timeout = 60_000) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout }).trim();

/** Puts a small copy for people to look at beside the picture, with .jpg at the end of its name. */
export function photographScreen(file: string): Picture {
  if (process.platform === 'darwin') {
    execFileSync('screencapture', ['-x', file]);
    execFileSync('sips', ['--setProperty', 'format', 'jpeg', '--resampleWidth', '640', file, '--out', `${file}.jpg`]);
  } else {
    powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
      $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $picture = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
      [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
      $picture.Save('${file}', [System.Drawing.Imaging.ImageFormat]::Png)
      $small = New-Object System.Drawing.Bitmap $picture, 640, ([int](640 * $screen.Height / $screen.Width))
      $small.Save('${file}.jpg', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  }
  return readPng(readFileSync(file));
}

/**
 * Clears the desktop of a Windows nobody has used yet: its welcome screen, the Start menu that opens
 * by itself, and whatever else is in the middle of the screen or floats above it, except windows of
 * the program that is being tested. Says what there was. Only for machines that are thrown away
 * afterwards.
 */
export function clearDesktop(tested = 'SwayDown'): string {
  return powershell(`Add-Type -Namespace Sway -Name Windows -MemberDefinition '
      [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long point);
      [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint which);
      [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int how);
      [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title);
      [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);'
    Add-Type -AssemblyName System.Windows.Forms
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $middle = [long][int]($screen.Height / 2) * 4294967296 + [long][int]($screen.Width / 2)
    # Done when there has been nothing else for four seconds.
    for ($clear = 0; $clear -lt 8; Start-Sleep -Milliseconds 500) {
      # A small one that floats above everything else.
      $small = [Sway.Windows]::FindWindow([NullString]::Value, 'System Properties')
      if ([Sway.Windows]::IsWindowVisible($small)) {
        $clear = 0
        'System Properties'
        [void][Sway.Windows]::ShowWindowAsync($small, 0)
      }
      $window = [Sway.Windows]::GetAncestor([Sway.Windows]::WindowFromPoint($middle), 2)
      $id = [uint32]0
      [void][Sway.Windows]::GetWindowThreadProcessId($window, [ref]$id)
      $name = (Get-Process -Id $id).ProcessName
      if ($name -in 'explorer', '${tested}') { $clear += 1; continue }
      $clear = 0
      $name
      if ($name -eq 'WWAHost') { Stop-Process -Id $id -Force }
      elseif ($name -match 'StartMenu|Search|ShellExperience') { [System.Windows.Forms.SendKeys]::SendWait('{ESC}') }
      else { [void][Sway.Windows]::ShowWindowAsync($window, 6) }
    }`, 150_000);
}

/** A real click in the middle of the screen, as a person would do it. */
export function click(): void {
  powershell(`Add-Type -Namespace Sway -Name Mouse -MemberDefinition '
      [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
      [DllImport("user32.dll")] public static extern void mouse_event(uint what, uint x, uint y, uint data, UIntPtr more);'
    Add-Type -AssemblyName System.Windows.Forms
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    [void][Sway.Mouse]::SetCursorPos([int]($screen.Width / 2), [int]($screen.Height / 2))
    foreach ($what in 2, 4) { [Sway.Mouse]::mouse_event($what, 0, 0, 0, [UIntPtr]::Zero) }`);
}

/** Just enough of PNG for a screenshot: eight bits for each colour, not interlaced. */
export function readPng(data: Buffer): Picture {
  const parts: Buffer[] = [];
  let [width, height, channels] = [0, 0, 0];
  for (let at = 8; at < data.length; ) {
    const size = data.readUInt32BE(at);
    const type = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      channels = { 2: 3, 6: 4 }[body[9]!] ?? 0;
      if (body[8] !== 8 || !channels || body[12] !== 0) throw new Error('This kind of PNG cannot be read here');
    }
    if (type === 'IDAT') parts.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const line = width * channels;
  const pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (line + 1)]!;
    for (let i = 0; i < line; i += 1) {
      const left = i >= channels ? pixels[y * line + i - channels]! : 0;
      const up = y ? pixels[(y - 1) * line + i]! : 0;
      const corner = y && i >= channels ? pixels[(y - 1) * line + i - channels]! : 0;
      const guess = [0, left, up, (left + up) >> 1, nearest(left, up, corner)][filter]!;
      pixels[y * line + i] = (raw[y * (line + 1) + 1 + i]! + guess) & 255;
    }
  }
  return {
    width,
    height,
    at(x, y) {
      const place = y * line + x * channels;
      return [pixels[place]!, pixels[place + 1]!, pixels[place + 2]!];
    },
  };
}

function nearest(left: number, up: number, corner: number): number {
  const guess = left + up - corner;
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** The colour the self-test fills the screen with. */
export const TEST_PAGE = [42, 157, 79] as const;

/** Whether the picture shows the test page at all. Screens have colour profiles of their own, so only roughly. */
export function showsTestPage({ width, height, at }: Picture): boolean {
  return at(width >> 1, height >> 1).every((part, i) => Math.abs(part - TEST_PAGE[i]!) < 45);
}

/** What differs from a colour, the one in the middle by itself, on the picture's outermost lines. Empty when nothing does. */
export function strangeEdges({ width, height, at }: Picture, lines = 3, colour?: readonly [number, number, number]): string[] {
  const expected = colour ?? at(width >> 1, height >> 1);
  // Phones decode the same video a little differently.
  const same = (x: number, y: number) => at(x, y).every((part, i) => Math.abs(part - expected[i]!) <= (colour ? 12 : 3));
  const found: string[] = [];
  const look = (name: string, length: number, place: (along: number, line: number) => [number, number]) => {
    for (let one = 0; one < lines; one += 1) {
      const strange = Array.from({ length }, (_, along) => place(along, one)).filter(([x, y]) => !same(x, y));
      if (strange.length) found.push(`${name}, line ${one}: ${strange.length} of ${length}, such as ${at(...strange[0]!).join(' ')} at ${strange[0]!.join(' ')}`);
    }
  };
  look('top', width, (x, line) => [x, line]);
  look('bottom', width, (x, line) => [x, height - 1 - line]);
  look('left', height, (y, line) => [line, y]);
  look('right', height, (y, line) => [width - 1 - line, y]);
  return found;
}
