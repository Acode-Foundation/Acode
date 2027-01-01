package com.foxdebug.acode.system;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import com.foxdebug.acode.MainActivity;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Keeps shortcuts working when the app icon changes, which disables the launcher component they belong to. */
final class ShortcutMover {

  private ShortcutMover() {}

  static void move(Context context, ComponentName launcher) {
    ShortcutManager shortcutManager = context.getSystemService(
      ShortcutManager.class
    );
    Map<String, ShortcutInfo> shortcuts = new HashMap<>();
    List<ShortcutInfo> current = new ArrayList<>(
      shortcutManager.getDynamicShortcuts()
    );
    current.addAll(shortcutManager.getPinnedShortcuts());
    for (ShortcutInfo shortcut : current) {
      if (shortcut.isImmutable()) continue;
      ShortcutInfo.Builder moved = new ShortcutInfo.Builder(
        context,
        shortcut.getId()
      ).setActivity(launcher);
      Intent[] intents = shortcut.getIntents();
      if (intents != null && intents.length > 0) {
        for (Intent intent : intents) openMainActivity(context, intent);
        moved.setIntents(intents);
      }
      shortcuts.put(shortcut.getId(), moved.build());
    }
    shortcutManager.updateShortcuts(new ArrayList<>(shortcuts.values()));
  }

  /** Older shortcuts open the icon's alias, whose name starts with that of the activity. */
  private static void openMainActivity(Context context, Intent intent) {
    ComponentName target = intent.getComponent();
    String activity = MainActivity.class.getName();
    if (target == null || !target.getClassName().startsWith(activity)) return;
    intent.setComponent(new ComponentName(context, activity));
  }
}
