package com.zhuyouxing.towermates;

import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Bundle;
import android.view.ContextThemeWrapper;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 游戏主容器。
 *
 * 这一层只做 H5 做不到、或做了也不稳的事：
 *   ① 物理返回键：先问页面（window.__tmBack），页面不接才弹退出确认——绝不一键退出
 *   ② 沉浸式：让 WebView 真的铺满，env(safe-area-inset-*) 才有值（index.html 里 viewport-fit=cover）
 *   ③ 关掉壳里不该有的东西：缩放、长按菜单、文本选中、系统字体缩放
 *   ④ 退到后台前强制落盘（引擎的自动存档有 350ms 防抖，不 flush 会丢最后一步）
 * 游戏逻辑一个字都不在这儿——H5 仍是唯一事实源。
 */
public class MainActivity extends BridgeActivity {

    private boolean exitDialogShowing = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 必须在 super.onCreate 之前注册，Bridge 初始化时才会认这个 plugin
        registerPlugin(TmNativePlugin.class);
        super.onCreate(savedInstanceState);

        applyImmersive();

        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null) {
            wv.setBackgroundColor(Color.parseColor("#07090f"));   // 与 index.html 的 theme-color 一致
            wv.setLongClickable(false);
            wv.setHapticFeedbackEnabled(false);
            wv.setOnLongClickListener(v -> true);                 // 长按不出系统菜单

            WebSettings s = wv.getSettings();
            s.setBuiltInZoomControls(false);
            s.setDisplayZoomControls(false);
            s.setSupportZoom(false);
            s.setDomStorageEnabled(true);      // 存档活不活全看这一行
            s.setDatabaseEnabled(true);
            s.setTextZoom(100);                // 跟随系统字体放大会把 HUD 撑坏
        }
    }

    private void applyImmersive() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (c != null) {
            c.hide(WindowInsetsCompat.Type.systemBars());
            // 边缘上滑临时唤出系统栏，不常驻——这样沾不到 HUD，也不挡手势条
            c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // 下拉通知栏 / 切后台回来，系统栏会自己冒出来，这里补一次
        if (hasFocus) applyImmersive();
    }

    @Override
    public void onPause() {
        // 引擎的存档是 350ms 防抖 + 一次显式 save()。退到后台时补这一下，
        // 玩家按 Home 前走的最后一步才不会白走。
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null) {
            wv.evaluateJavascript(
                "(function(){try{window.Engine&&window.Engine.save&&window.Engine.save();}catch(e){}})()",
                null);
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            confirmExit();
            return;
        }
        // 注意：这里**不**调用 super.onBackPressed()——一调就是默认的 finish()，
        // 「一按就退出」正是要避免的那件事。
        wv.evaluateJavascript(
            "(function(){try{return !!(window.__tmBack&&window.__tmBack())}catch(e){return false}})()",
            value -> {
                if (!"true".equals(value)) confirmExit();
            });
    }

    /** 退出二次确认。局内进度已经落盘（见 onPause），这里只问一句。 */
    private void confirmExit() {
        if (exitDialogShowing || isFinishing()) return;
        exitDialogShowing = true;
        AlertDialog d = new AlertDialog.Builder(new ContextThemeWrapper(this, R.style.TmDialog))
                .setTitle("离开魔塔")
                .setMessage("现在退出，下次进来还能接着走。")
                .setPositiveButton("退出", (dialog, which) -> finishAffinity())
                .setNegativeButton("继续玩", null)
                .create();
        d.setOnDismissListener(dialog -> exitDialogShowing = false);
        d.show();
    }
}
