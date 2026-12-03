package com.zhuyouxing.towermates;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * 首次启动的隐私门。它是**启动入口**，不是游戏上面盖的一层弹窗——
 * 这一条决定了合规语义：玩家点「不同意」时，WebView 从没被创建过，
 * 游戏代码一行没跑，localStorage 一个字节没写。这是「拒绝则不初始化任何本地存储」
 * 唯一干净的实现方式（做在 H5 里就得改启动链）。
 *
 * 界面全代码构建：这一屏不该为了排版引入 AppCompat / 布局文件，
 * 它只需要在冷启动的第一秒稳。
 */
public class GateActivity extends Activity {

    private static final String PREFS = "tm_privacy";
    private static final String KEY_AGREED = "agreed_v1";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (sp.getBoolean(KEY_AGREED, false)) {
            enterGame();
            return;
        }
        setContentView(buildUi(sp));
    }

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private View buildUi(final SharedPreferences sp) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#07090f"));
        root.setPadding(dp(24), dp(38), dp(24), dp(20));

        TextView title = new TextView(this);
        title.setText("隐私政策");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTextColor(Color.parseColor("#e0a13c"));
        title.setGravity(Gravity.START);
        root.addView(title);

        TextView sub = new TextView(this);
        sub.setText("余烬魔塔 · 单机版 · 版本 1.0.0");
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        sub.setTextColor(Color.parseColor("#9aa0ab"));
        sub.setPadding(0, dp(6), 0, 0);
        root.addView(sub);

        ScrollView scroll = new ScrollView(this);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        slp.topMargin = dp(16);
        scroll.setLayoutParams(slp);
        scroll.setVerticalScrollBarEnabled(true);

        TextView body = new TextView(this);
        body.setText(readPolicy());
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        body.setTextColor(Color.parseColor("#cfc9bd"));
        body.setLineSpacing(dp(5), 1f);
        body.setTextIsSelectable(false);
        scroll.addView(body, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(scroll);

        TextView note = new TextView(this);
        note.setText("点「同意并开始」即表示你已阅读并同意以上全部内容。");
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        note.setTextColor(Color.parseColor("#7d818a"));
        note.setPadding(0, dp(14), 0, dp(12));
        root.addView(note);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);

        Button refuse = new Button(this);
        refuse.setText("不同意，退出");
        refuse.setAllCaps(false);
        refuse.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        refuse.setTextColor(Color.parseColor("#9aa0ab"));
        refuse.setBackground(outlineBg());
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        rlp.rightMargin = dp(10);
        row.addView(refuse, rlp);

        Button agree = new Button(this);
        agree.setText("同意并开始");
        agree.setAllCaps(false);
        agree.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        agree.setTextColor(Color.parseColor("#1a1206"));
        agree.setBackground(fillBg());
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(0, dp(46), 1.4f);
        row.addView(agree, alp);

        root.addView(row);

        refuse.setOnClickListener(v -> finishAffinity());

        agree.setOnClickListener(v -> {
            // 只有走到这里才第一次写盘：同意这件事本身记一笔，下次直接进游戏
            sp.edit().putBoolean(KEY_AGREED, true).apply();
            enterGame();
        });

        return root;
    }

    private GradientDrawable fillBg() {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.RECTANGLE);
        d.setColor(Color.parseColor("#e0a13c"));
        d.setCornerRadius(dp(10));
        return d;
    }

    private GradientDrawable outlineBg() {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.RECTANGLE);
        d.setColor(Color.TRANSPARENT);
        d.setCornerRadius(dp(10));
        d.setStroke(dp(1), Color.parseColor("#3a3730"));
        return d;
    }

    private String readPolicy() {
        try (InputStream in = getResources().openRawResource(R.raw.privacy)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            return new String(bo.toByteArray(), "UTF-8");
        } catch (Exception e) {
            return "隐私政策读取失败。请通过 TapTap 该游戏页面的「反馈」入口联系我们。";
        }
    }

    private void enterGame() {
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    /** 这一屏按返回＝不同意：直接退，不弹二确认（退出是这里的默认语义） */
    @Override
    public void onBackPressed() {
        finishAffinity();
    }
}
