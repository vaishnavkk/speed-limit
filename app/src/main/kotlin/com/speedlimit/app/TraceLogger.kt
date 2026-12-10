package com.speedlimit.app

import android.content.Context
import com.speedlimit.core.MatchDetails
import com.speedlimit.core.Resolution
import java.io.BufferedWriter
import java.io.File
import java.io.FileWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class TraceLogger(private val context: Context) {
    private var writer: BufferedWriter? = null
    private val timeFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US)

    @Synchronized
    fun open() {
        if (writer != null) return
        val dir = logsDir(context) ?: return
        dir.mkdirs()
        pruneOldLogs(dir, MAX_FILES - 1)
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
        val file = File(dir, "trace-$stamp.csv")
        writer = BufferedWriter(FileWriter(file, true)).apply {
            write("time,lat,lon,speedMps,accuracyM,bearing,segmentId,output")
            newLine()
            flush()
        }
    }

    @Synchronized
    fun log(
        timestampMs: Long,
        lat: Double,
        lon: Double,
        speedMps: Double,
        accuracyM: Double,
        bearingDeg: Double,
        details: MatchDetails,
    ) {
        val w = writer ?: return
        val timeStr = timeFmt.format(Date(timestampMs))
        val bearingStr = if (bearingDeg.isNaN()) "" else String.format(Locale.US, "%.1f", bearingDeg)
        val segIdStr = details.matchedSegmentId?.toString() ?: ""
        val outputStr = when (val d = details.displayed) {
            is Resolution.Known -> d.limitKmh.toString()
            is Resolution.Unknown -> d.reason
        }
        val row = listOf(
            csv(timeStr),
            String.format(Locale.US, "%.6f", lat),
            String.format(Locale.US, "%.6f", lon),
            String.format(Locale.US, "%.2f", speedMps),
            if (accuracyM.isFinite()) String.format(Locale.US, "%.1f", accuracyM) else "",
            bearingStr,
            segIdStr,
            csv(outputStr),
        ).joinToString(",")
        w.write(row)
        w.newLine()
        w.flush()
    }

    @Synchronized
    fun close() {
        try {
            writer?.flush()
            writer?.close()
        } catch (_: Exception) {
        } finally {
            writer = null
        }
    }

    private fun csv(value: String): String =
        if (value.contains(',') || value.contains('"') || value.contains('\n')) {
            "\"" + value.replace("\"", "\"\"") + "\""
        } else {
            value
        }

    companion object {
        private const val MAX_FILES = 20

        fun logsDir(context: Context): File? =
            context.getExternalFilesDir("logs") ?: File(context.filesDir, "logs")

        fun latestLogFile(context: Context): File? {
            val dir = logsDir(context) ?: return null
            if (!dir.exists()) return null
            return dir.listFiles { f -> f.isFile && f.name.startsWith("trace-") && f.name.endsWith(".csv") }
                ?.maxByOrNull { it.name }
        }

        private fun pruneOldLogs(dir: File, keepCount: Int) {
            val files = dir.listFiles { f -> f.isFile && f.name.startsWith("trace-") && f.name.endsWith(".csv") }
                ?.sortedByDescending { it.name }
                ?: return
            files.drop(keepCount).forEach { it.delete() }
        }
    }
}
