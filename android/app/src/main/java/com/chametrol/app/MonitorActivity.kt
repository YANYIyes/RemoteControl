package com.chametrol.app

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.github.mikephil.charting.charts.LineChart
import com.github.mikephil.charting.components.XAxis
import com.github.mikephil.charting.data.Entry
import com.github.mikephil.charting.data.LineData
import com.github.mikephil.charting.data.LineDataSet
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * v2.2 实时监控页: CPU/内存曲线 + 磁盘/网络速率 + 电池 + Top 进程
 * 轮询 monitor.stats (1s)，图表用 MPAndroidChart
 */
class MonitorActivity : AppCompatActivity() {

    private lateinit var ws: WsClient
    private lateinit var cpuChart: LineChart
    private lateinit var memChart: LineChart
    private lateinit var tvCpu: TextView
    private lateinit var tvMem: TextView
    private lateinit var tvDisk: TextView
    private lateinit var tvNet: TextView
    private lateinit var tvBattery: TextView
    private lateinit var tvUptime: TextView
    private lateinit var tvTopProcs: TextView
    private var polling = false

    private val cpuEntries = ArrayList<Entry>()
    private val memEntries = ArrayList<Entry>()
    private var tick = 0f
    private val maxPoints = 60

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_monitor)

        ws = ChametrolApp.ws
        cpuChart = findViewById(R.id.cpuChart)
        memChart = findViewById(R.id.memChart)
        tvCpu = findViewById(R.id.tvCpu)
        tvMem = findViewById(R.id.tvMem)
        tvDisk = findViewById(R.id.tvDisk)
        tvNet = findViewById(R.id.tvNet)
        tvBattery = findViewById(R.id.tvBattery)
        tvUptime = findViewById(R.id.tvUptime)
        tvTopProcs = findViewById(R.id.tvTopProcs)

        setupChart(cpuChart, "CPU %", Color.parseColor("#4CAF50"), 100f)
        setupChart(memChart, "MEM %", Color.parseColor("#2196F3"), 100f)

        findViewById<View>(R.id.btnBack).setOnClickListener { finish() }
    }

    private fun setupChart(chart: LineChart, label: String, color: Int, max: Float) {
        chart.description.isEnabled = false
        chart.setTouchEnabled(false)
        chart.setNoDataText("采集中…")
        chart.axisLeft.axisMaximum = max
        chart.axisLeft.axisMinimum = 0f
        chart.axisRight.isEnabled = false
        chart.xAxis.position = XAxis.XAxisPosition.BOTTOM
        chart.xAxis.setDrawGridLines(false)
        chart.xAxis.setDrawLabels(false)
        chart.legend.isEnabled = false
        val ds = LineDataSet(ArrayList(), label).apply {
            this.color = color
            lineWidth = 2f
            setDrawCircles(false)
            setDrawValues(false)
            isHighlightEnabled = false
        }
        chart.data = LineData(ds)
        chart.invalidate()
    }

    private fun appendPoint(chart: LineChart, entries: ArrayList<Entry>, value: Float) {
        entries.add(Entry(tick, value))
        if (entries.size > maxPoints) entries.removeAt(0)
        (chart.data.dataSets[0] as LineDataSet).values = entries
        chart.data.notifyDataChanged()
        chart.notifyDataSetChanged()
        chart.setVisibleXRangeMaximum(maxPoints.toFloat())
        chart.moveViewToX(tick)
        chart.invalidate()
    }

    override fun onResume() {
        super.onResume()
        polling = true
        lifecycleScope.launch {
            while (polling) {
                try {
                    val r = ws.monitorStats()
                    if (r.optBoolean("ok") == true) runOnUiThread { render(r) }
                } catch (e: Exception) {
                    runOnUiThread { Toast.makeText(this@MonitorActivity, "采集失败: ${e.message}", Toast.LENGTH_SHORT).show() }
                }
                kotlinx.coroutines.delay(1000)
                tick += 1f
            }
        }
    }

    override fun onPause() {
        super.onPause()
        polling = false
    }

    private fun render(m: JSONObject) {
        val cpu = m.optDouble("cpuLoad", 0.0)
        val memTotal = m.optLong("memTotal", 0)
        val memFree = m.optLong("memFree", 0)
        val memPct = if (memTotal > 0) (1.0 - memFree.toDouble() / memTotal) * 100 else 0.0

        tvCpu.text = "CPU ${cpu.toInt()}%"
        tvMem.text = "内存 ${memPct.toInt()}%  (${fmtBytes(memTotal - memFree)} / ${fmtBytes(memTotal)})"
        appendPoint(cpuChart, cpuEntries, cpu.toFloat())
        appendPoint(memChart, memEntries, memPct.toFloat())

        val diskR = m.optLong("diskRead", 0)
        val diskW = m.optLong("diskWrite", 0)
        val netRx = m.optLong("netRx", 0)
        val netTx = m.optLong("netTx", 0)
        tvDisk.text = "磁盘  ↓ ${fmtSpeed(diskR)}  ↑ ${fmtSpeed(diskW)}"
        tvNet.text = "网络  ↓ ${fmtSpeed(netRx)}  ↑ ${fmtSpeed(netTx)}"

        val up = m.optLong("upSec", 0)
        val d = up / 86400; val h = up % 86400 / 3600; val mi = up % 3600 / 60
        tvUptime.text = "开机 ${d}天${h}小时${mi}分"

        val bat = m.optJSONObject("battery")
        tvBattery.visibility = if (bat != null) View.VISIBLE else View.GONE
        if (bat != null) {
            val state = if (bat.optBoolean("charging")) "⚡充电中" else "🔋电池"
            tvBattery.text = "$state ${bat.optInt("chargePercent", 0)}%"
        }

        val sb = StringBuilder()
        val tops = m.optJSONArray("topProcs") ?: return
        for (i in 0 until minOf(tops.length(), 10)) {
            val p = tops.optJSONObject(i) ?: continue
            sb.append(String.format("%-28s %5.1f%%  %s\n", p.optString("name").take(28), p.optDouble("cpu", 0.0), fmtBytes(p.optLong("memBytes", 0))))
        }
        tvTopProcs.text = sb.toString().trim()
    }

    private fun fmtBytes(b: Long): String = when {
        b >= 1L shl 30 -> String.format("%.1fGB", b / 1073741824.0)
        b >= 1L shl 20 -> String.format("%.0fMB", b / 1048576.0)
        b >= 1L shl 10 -> String.format("%.0fKB", b / 1024.0)
        else -> "${b}B"
    }
    private fun fmtSpeed(bps: Long): String = fmtBytes(bps) + "/s"
}
