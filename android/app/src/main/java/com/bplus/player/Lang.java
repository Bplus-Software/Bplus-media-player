package com.bplus.player;

import android.content.Context;

/** App-language lookup for code that runs outside MainActivity (service, job, receiver). */
public final class Lang {
  private Lang() {}

  public static boolean english(Context c) {
    String m = c.getSharedPreferences("prefs", 0).getString("lang", "system");
    if (m.equals("en")) return true;
    if (m.equals("ar")) return false;
    return !c.getResources()
        .getConfiguration()
        .getLocales()
        .get(0)
        .getLanguage()
        .equals("ar");
  }

  public static String tr(Context c, String ar, String en) {
    return english(c) ? en : ar;
  }
}
