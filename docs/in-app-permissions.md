# What the apps in Acode can use

Pages that Acode opens can use the phone's hardware: the HTML apps and websites of the app drawer,
and plugins. None of it is requested for them when Acode starts. The first time that a page uses
something, Acode asks for that page, then Android or iOS asks for Acode. A page's answer is kept until
it closes.

Acode itself still asks for notifications when it first starts on Android 13 and later, and for the
storage on earlier versions.

| Feature | JavaScript | Android | iOS |
|---|---|---|---|
| Camera, microphone | `navigator.mediaDevices.getUserMedia` | Yes | Yes |
| Location | `navigator.geolocation` | Approximate only | Yes |
| Speech to text | `webkitSpeechRecognition` | No | Yes |
| Bluetooth Low Energy | `navigator.bluetooth`, part of [Web Bluetooth](https://developer.mozilla.org/docs/Web/API/Web_Bluetooth_API) | 12 and later | Yes |
| Joining a Wi-Fi network | `navigator.wifi` | 10 and later | Yes |
| Notifications | `Notification` | Yes | Yes |
| Reminders | `navigator.reminders` | Yes | Yes |

Only secure pages have the last four: HTTPS websites, the apps of the drawer and Acode itself. Check
that an API is there before using it, as in `if (navigator.bluetooth)`.

## Bluetooth

```js
const device = await navigator.bluetooth.requestDevice({
	filters: [{ services: ["heart_rate"] }],
});
const server = await device.gatt.connect();
const service = await server.getPrimaryService("heart_rate");
const rate = await service.getCharacteristic("heart_rate_measurement");
rate.addEventListener("characteristicvaluechanged", ({ target }) =>
	console.log(target.value.getUint8(1)),
);
await rate.startNotifications();
```

The user picks the device from a list, and the page reaches only that one. Descriptors,
`getDevices()` and classic Bluetooth, such as serial ports and speakers, aren't supported.

## Wi-Fi

```js
await navigator.wifi.connect({ ssid: "My-Device", password: "secret123" });
const status = await fetch("http://192.168.4.1/status");
await navigator.wifi.disconnect();
```

This is for talking to a nearby device, for example to set it up. The phone leaves the network when
the page closes. On Android, everything in Acode uses the network, such as the terminal, but only while
the page is on screen. iOS also leaves it when Acode is in the background, and may report success for a
network that is out of reach. Pages can't read the name of the current network or list those nearby,
because both need the precise location.

## Notifications and reminders

```js
await navigator.reminders.schedule({
	id: "water",
	title: "Drink water",
	body: "A glass of it",
	at: Date.now() + 60 * 60 * 1000,
});
await navigator.reminders.getAll(); // those that haven't shown yet
await navigator.reminders.cancel("water");
```

A reminder shows even if Acode is closed, and after the phone restarts. Scheduling the same `id`
again replaces it. Tapping it opens its app, and deleting the app cancels its reminders.

`Notification.permission` is `"default"` until shortly after the page has loaded. To know it right
away, await `Notification.requestPermission()`, which asks only what isn't answered yet.

A page can show 10 notifications a minute, which includes reminders that are due within a minute. After
that, a notification fires its `error` event and `schedule` fails with a `QuotaExceededError`.

- **Android:** they make a sound and pop up. They can be some minutes late until the user allows
  "Alarms & reminders", which Acode offers once. All apps together can have 400 waiting; after that,
  `schedule` fails with a `QuotaExceededError`.
- **iOS:** they are time-sensitive, so they show during a Focus unless the user turns that off. iOS
  keeps at most 64 at a time for all of Acode.

## Store reviews

As of January 2027, Google Play asks for no declaration for any of these permissions. Before adding
more, note what would need one:

- **Precise location** (`ACCESS_FINE_LOCATION`) needs a declaration, and so would Bluetooth before
  Android 12, which needs that permission. This is why location is approximate.
- **`USE_EXACT_ALARM`** is only for alarm and calendar apps. `SCHEDULE_EXACT_ALARM`, which the user
  allows in the settings, isn't.
- **Background location, contacts, and all photos or files** need a justification in both stores.

Each release needs these answers to be current:

- **Google Play, Data safety:** pages use the camera, microphone, location and Bluetooth on the
  phone, and Acode sends none of it to its own servers. Check in the free edition whether the ads SDK
  collects the approximate location once the user has allowed it.
- **App Store, App Privacy:** the same. In the review notes, say that the permissions are for the
  apps that users write, and how to open one from the drawer.
- **Apple Developer portal:** `app.acode` needs the Time Sensitive Notifications and Hotspot
  capabilities. See [Releasing](releasing.md#app-store).
