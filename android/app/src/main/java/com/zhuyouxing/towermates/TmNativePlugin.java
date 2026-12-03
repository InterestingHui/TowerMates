package com.zhuyouxing.towermates;

import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * H5 与安卓之间的最小接口面。
 * 只暴露「H5 自己绝对做不到」的两件事——屏幕常亮、版本号。
 * 返回键、沉浸式、存储都留在 MainActivity 里，不从这里过（少一层就少一处静默失败）。
 *
 * JS 侧调用：Capacitor.Plugins.TmNative.setKeepAwake({ on: true })
 */
@CapacitorPlugin(name = "TmNative")
public class TmNativePlugin extends Plugin {

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        Boolean on = call.getBoolean("on", Boolean.TRUE);
        final boolean wanted = on != null && on;
        getActivity().runOnUiThread(() -> {
            if (wanted) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void getVersion(PluginCall call) {
        JSObject o = new JSObject();
        o.put("versionName", BuildConfig.VERSION_NAME);
        o.put("versionCode", BuildConfig.VERSION_CODE);
        o.put("packageName", getContext().getPackageName());
        call.resolve(o);
    }
}
