package com.chametrol.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * v2.2 工具箱页: 网络测速 / 剪贴板同步 / 文件上传下载 / 应用启动器
 */
class ToolsActivity : AppCompatActivity() {

    private lateinit var ws: WsClient
    private lateinit var tvResult: TextView
    private lateinit var etClipboard: EditText
    private lateinit var etPath: EditText
    private lateinit var etAppName: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_tools)

        ws = ChametrolApp.ws
        tvResult = findViewById(R.id.tvResult)
        etClipboard = findViewById(R.id.etClipboard)
        etPath = findViewById(R.id.etPath)
        etAppName = findViewById(R.id.etAppName)

        findViewById<View>(R.id.btnBack).setOnClickListener { finish() }
        findViewById<View>(R.id.btnSpeedTest).setOnClickListener { doSpeedTest() }
        findViewById<View>(R.id.btnSendClip).setOnClickListener { doSendClipboard() }
        findViewById<View>(R.id.btnUpload).setOnClickListener { doUpload() }
        findViewById<View>(R.id.btnDownload).setOnClickListener { doDownload() }
        findViewById<View>(R.id.btnLaunch).setOnClickListener { doLaunch() }

        ws.speedTestListener = { r -> runOnUiThread { showSpeed(r) } }
    }

    private fun log(s: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        tvResult.text = "[$ts] $s\n" + tvResult.text.toString().take(4000)
    }

    private fun doSpeedTest() {
        lifecycleScope.launch {
            try {
                log("测速中…(约10秒)")
                ws.speedTest()
            } catch (e: Exception) { log("测速失败: ${e.message}") }
        }
    }

    private fun showSpeed(r: JSONObject) {
        val down = r.optJSONObject("download")
        val up = r.optJSONObject("upload")
        log(String.format("测速完成: 下载 %.2f Mbps | 上传 %.2f Mbps", down?.optDouble("mbps", 0.0) ?: 0.0, up?.optDouble("mbps", 0.0) ?: 0.0))
    }

    private fun doSendClipboard() {
        val text = etClipboard.text.toString()
        if (text.isBlank()) { Toast.makeText(this, "先输入要发送的内容", Toast.LENGTH_SHORT).show(); return }
        lifecycleScope.launch {
            try {
                val r = ws.setClipboard(text)
                if (r.optBoolean("ok") == true) {
                    log("✅ 已复制到电脑剪贴板 (${text.length} 字符)")
                    Toast.makeText(this@ToolsActivity, "已发送到电脑剪贴板", Toast.LENGTH_SHORT).show()
                } else log("❌ ${r.optString("error")}")
            } catch (e: Exception) { log("❌ ${e.message}") }
        }
    }

    private fun doUpload() {
        // 从手机 Download 目录选一个固定演示文件；真实场景走 SAF 选择器
        lifecycleScope.launch {
            try {
                val dir = java.io.File(getExternalFilesDir(null), "upload")
                if (!dir.exists()) dir.mkdirs()
                val demo = java.io.File(dir, "chametrol-upload-demo.txt")
                demo.writeText("Chametrol v2.2 upload demo\n时间: ${Date()}\n")
                log("上传 ${demo.name} (${demo.length()}B)…")
                val r = ws.uploadFile(demo.name, demo.readBytes())
                log("✅ 上传成功: ${r.optString("path")}")
            } catch (e: Exception) { log("❌ 上传失败: ${e.message}") }
        }
    }

    private fun doDownload() {
        val p = etPath.text.toString().trim()
        if (p.isBlank()) { Toast.makeText(this, "输入电脑上的文件路径", Toast.LENGTH_SHORT).show(); return }
        lifecycleScope.launch {
            try {
                log("下载 $p …")
                val (name, data) = ws.downloadFile(p)
                val dir = java.io.File(getExternalFilesDir(null), "download")
                if (!dir.exists()) dir.mkdirs()
                val out = java.io.File(dir, name)
                out.writeBytes(data)
                log("✅ 已保存: ${out.absolutePath} (${data.size}B)")
            } catch (e: Exception) { log("❌ ${e.message}") }
        }
    }

    private fun doLaunch() {
        val name = etAppName.text.toString().trim()
        if (name.isBlank()) { Toast.makeText(this, "输入应用名 (需服务端白名单)", Toast.LENGTH_SHORT).show(); return }
        lifecycleScope.launch {
            try {
                val r = ws.launchApp(name)
                if (r.optBoolean("ok") == true) log("✅ 已启动 ${r.optInt("pid")} (running=${r.optBoolean("running")})")
                else log("❌ ${r.optString("error")}${r.optJSONArray("available")?.let { " 可用: $it" } ?: ""}")
            } catch (e: Exception) { log("❌ ${e.message}") }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        ws.speedTestListener = null
    }
}
