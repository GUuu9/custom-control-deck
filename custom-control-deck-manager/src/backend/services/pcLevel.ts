// IAudioEndpointVolume methods must follow the COM vtable order through GetMasterVolumeLevelScalar.
const endpoint = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class Enumerator {}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Devices {
  void EnumAudioEndpoints();
  void GetDefaultAudioEndpoint(int flow, int role, out Device device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Device {
  void Activate(ref Guid iid, uint context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object endpoint);
}
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Volume {
  void RegisterControlChangeNotify();
  void UnregisterControlChangeNotify();
  void GetChannelCount();
  void SetMasterVolumeLevel();
  void SetMasterVolumeLevelScalar(float level, IntPtr context);
  void GetMasterVolumeLevel();
  void GetMasterVolumeLevelScalar(out float level);
}
public static class DeckAudio {
  public static int Level(int target) {
    Device device;
    ((Devices)new Enumerator()).GetDefaultAudioEndpoint(0, 1, out device);
    Guid iid = typeof(Volume).GUID;
    object result;
    device.Activate(ref iid, 23, IntPtr.Zero, out result);
    Volume volume = (Volume)result;
    if (target >= 0) volume.SetMasterVolumeLevelScalar(target / 100f, IntPtr.Zero);
    float level;
    volume.GetMasterVolumeLevelScalar(out level);
    return (int)Math.Round(level * 100);
  }
}
'@
`;

export type LevelKind = 'volume' | 'brightness';

export function windowsLevel(kind: LevelKind, target: number | null) {
  if (kind === 'volume') return endpoint + '[DeckAudio]::Level(' + (target ?? -1) + ')';
  return `
    $display = Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightness -Filter 'Active=True' | Select-Object -First 1
    if (!$display) { throw 'Brightness unavailable' }
    ${target === null ? '' : `
    $method = Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightnessMethods | Where-Object InstanceName -eq $display.InstanceName
    if (!$method -or $method.WmiSetBrightness(0, ${target}).ReturnValue -ne 0) { throw 'Brightness failed' }
    Start-Sleep -Milliseconds 180
    $display.Get()`}
    [int]$display.CurrentBrightness`;
}

export function macVolume(target: number | null) {
  return `if output volume of (get volume settings) is missing value then return "unsupported"
${target === null ? '' : 'set volume output volume ' + target}
return output volume of (get volume settings)`;
}

// DisplayServices is private. Fail closed when the built-in panel cannot report a level.
export function macBrightness(display: number, target: number | null) {
  return `
    ObjC.import('/System/Library/PrivateFrameworks/DisplayServices.framework');
    ObjC.bindFunction('DisplayServicesGetBrightness', ['int', ['unsigned int', 'float *']]);
    function read() {
      const value = Ref();
      if ($.DisplayServicesGetBrightness(${display}, value) !== 0) throw Error('Unavailable');
      return Math.round(value[0] * 100);
    }
    ${target === null ? '' : `
    read();
    ObjC.bindFunction('DisplayServicesSetBrightness', ['int', ['unsigned int', 'float']]);
    if ($.DisplayServicesSetBrightness(${display}, ${target / 100}) !== 0) throw Error('Unsupported');
    delay(0.2);`}
    read();`;
}
