package io.github.gmwester.swaydown

import android.Manifest
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.MediaStore.MediaColumns
import androidx.annotation.RequiresApi
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.TimeUnit

/**
 * The folder with the finished videos. It belongs to the person: other apps see what is in it, and it stays
 * when SwayDown is removed. That is [USUAL], or a folder they picked, which Android gives as an address.
 *
 * A video is written in the app's own folder first. Nothing unfinished ever lies among the person's files.
 */
class Shelf(private val app: SwayDown) {
    private class Wish(val folder: String, val subfolder: String?, val name: String)

    private val unfinished = File(app.filesDir, "unfinished")
    private val wishes = ConcurrentHashMap<String, Wish>()
    private val resolver get() = app.contentResolver

    init {
        // From before the app was ended in the middle of something.
        unfinished.deleteRecursively()
    }

    /** Makes sure that something can be saved in a folder, and gives a file to write to until it is finished. */
    fun reserve(folder: String, subfolder: String?, name: String): String {
        if (folder == USUAL) checkUsual() else checkPicked(folder.toTree())
        unfinished.mkdirs()
        val file = File(unfinished, "${UUID.randomUUID()}.mkv")
        wishes[file.path] = Wish(folder, subfolder, name)
        return file.path
    }

    /** Puts the finished file into the person's folder. Android gives it another name if there is one like it. */
    fun finish(unfinished: String): Pair<String, Long> {
        val from = File(unfinished)
        val wish = wishes[unfinished] ?: throw IOException("Nobody asked for $unfinished")
        val bytes = from.length()
        val address = when {
            wish.folder != USUAL -> toPicked(from, wish)
            Build.VERSION.SDK_INT >= 29 -> toMovies(from, wish)
            else -> toMoviesByPath(from, wish)
        }
        release(unfinished)
        return address.toString() to bytes
    }

    fun release(unfinished: String) {
        wishes.remove(unfinished)
        File(unfinished).delete()
    }

    /** Whether a finished video is still there. */
    fun has(address: String): Boolean = runCatching {
        val file = Uri.parse(address)
        if (file.scheme == "file") return File(file.path!!).exists()
        // Without what the person has thrown away, though it can still be taken back for some weeks.
        resolver.query(file, arrayOf(if (file.authority == MediaStore.AUTHORITY) MediaColumns._ID else Document.COLUMN_DOCUMENT_ID), null, null, null)?.use { it.count > 0 } ?: false
    }.getOrDefault(false)

    /** Says what is missing when there is no room for a video, twice for a moment, and for what is still to come of its parts. */
    fun tooSmall(unfinished: String, bytes: Long, parts: Long): String? {
        val folder = wishes[unfinished]?.folder ?: return null
        val there = if (folder == USUAL) Environment.getExternalStorageDirectory() else placeOf(folder.toTree())
        val here = app.filesDir
        val storage = app.getSystemService(StorageManager::class.java)
        val same = there == null || runCatching { storage.getUuidForPath(there) == storage.getUuidForPath(here) }.getOrDefault(true)
        val needs = if (same) listOf(here to 2 * bytes + parts) else listOf(here to bytes + parts, there!! to bytes)
        val (place, needed) = needs.firstOrNull { (place, needed) -> place.usableSpace < needed } ?: return null
        return "$needed bytes needed in $place"
    }

    /** What a folder is called, for people. */
    fun nameOf(folder: String): String {
        if (folder == USUAL) return USUAL
        val (volume, path) = Uri.parse(folder).let(DocumentsContract::getTreeDocumentId).split(':', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
        val storage = app.getSystemService(StorageManager::class.java)
        val card = if (volume == PRIMARY) null else storage.storageVolumes.find { it.uuid == volume }?.getDescription(app) ?: volume
        return listOfNotNull(card, path.ifEmpty { null }).joinToString("/").ifEmpty { "/" }
    }

    /** Keeps the right to a folder somebody picked, also after the phone was started anew. */
    fun keep(folder: Uri) = resolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)

    // The usual folder

    private fun checkUsual() {
        if (Environment.getExternalStorageState() != Environment.MEDIA_MOUNTED) throw IOException("EACCES: the phone's storage cannot be written to now")
        if (Build.VERSION.SDK_INT < 29 && app.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            throw IOException("EACCES: Android was not allowed to save files")
        }
    }

    @RequiresApi(29)
    private fun toMovies(from: File, wish: Wish): Uri {
        val file = newMovie(wish)
        orElse({ resolver.delete(file, null, null) }) {
            copy(from, file)
            val shown = named(wish.name) { name ->
                val change = ContentValues().apply {
                    put(MediaColumns.IS_PENDING, 0)
                    if (name != wish.name) put(MediaColumns.DISPLAY_NAME, name)
                }
                resolver.update(file, change, null, null)
            }
            if (shown == 0) throw IOException("The video was gone before it was finished")
        }
        return file
    }

    @RequiresApi(29)
    private fun newMovie(wish: Wish): Uri = named(wish.name) { name ->
        val about = ContentValues().apply {
            put(MediaColumns.DISPLAY_NAME, name)
            put(MediaColumns.MIME_TYPE, MKV)
            put(MediaColumns.RELATIVE_PATH, listOfNotNull(USUAL, wish.subfolder).joinToString("/"))
            // Nobody else sees it until it is whole.
            put(MediaColumns.IS_PENDING, 1)
        }
        resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), about)
    }

    /**
     * Android gives a video another name by itself when there is a file with this one. It only fails when that
     * was another app's, or SwayDown's before it was installed anew, and was deleted without Android noticing.
     * Some versions say so when the video is made, others when it is to be seen.
     */
    private fun <Result : Any> named(name: String, attempt: (String) -> Result?): Result {
        val stem = name.removeSuffix(ENDING)
        var trouble: Exception? = null
        for (turn in 1..TURNS) {
            try {
                attempt(if (turn == 1) name else "$stem ($turn)$ENDING")?.let { return it }
            } catch (problem: Exception) {
                trouble = problem
            }
        }
        throw IOException("Android did not take the video: $trouble")
    }

    /** Before Android 10 it is a folder like any other. The phone's gallery has to be told. */
    private fun toMoviesByPath(from: File, wish: Wish): Uri {
        @Suppress("DEPRECATION")
        val folder = listOfNotNull(Environment.getExternalStorageDirectory(), USUAL, wish.subfolder).joinToString("/").let(::File)
        // Another video may be making it in this very moment.
        folder.mkdirs()
        if (!folder.isDirectory) throw IOException("EACCES: the folder could not be made")
        val name = wish.name.removeSuffix(ENDING)
        val file = generateSequence(1) { it + 1 }.map { File(folder, if (it == 1) wish.name else "$name ($it)$ENDING") }.first { it.createNewFile() }
        orElse({ file.delete() }) { from.copyTo(file, overwrite = true, BLOCK) }
        val seen = SynchronousQueue<Uri>()
        MediaScannerConnection.scanFile(app, arrayOf(file.path), arrayOf(MKV)) { _, address -> seen.offer(address ?: Uri.fromFile(file), 1, TimeUnit.SECONDS) }
        return seen.poll(20, TimeUnit.SECONDS) ?: Uri.fromFile(file)
    }

    // A folder the person picked

    private fun checkPicked(folder: Uri) {
        val able = runCatching { resolver.query(folder, arrayOf(Document.COLUMN_FLAGS), null, null, null)?.use { if (it.moveToFirst()) it.getInt(0) else 0 } }.getOrNull() ?: 0
        if (able and Document.FLAG_DIR_SUPPORTS_CREATE == 0) throw IOException("EACCES: the folder is gone, or nothing may be saved in it")
    }

    private fun toPicked(from: File, wish: Wish): Uri {
        val root = wish.folder.toTree()
        checkPicked(root)
        val folder = if (wish.subfolder == null) root else subfolder(root, wish.subfolder)
        val file = DocumentsContract.createDocument(resolver, folder, MKV, wish.name) ?: throw IOException("Android did not take the video")
        orElse({ runCatching { DocumentsContract.deleteDocument(resolver, file) } }) { copy(from, file) }
        return file
    }

    @Synchronized
    private fun subfolder(root: Uri, name: String): Uri {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(root, DocumentsContract.getDocumentId(root))
        resolver.query(children, arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE), null, null, null)?.use {
            while (it.moveToNext()) {
                if (it.getString(1) == name && it.getString(2) == Document.MIME_TYPE_DIR) return DocumentsContract.buildDocumentUriUsingTree(root, it.getString(0))
            }
        }
        return DocumentsContract.createDocument(resolver, root, Document.MIME_TYPE_DIR, name) ?: throw IOException("EACCES: Android did not make the folder $name")
    }

    private fun String.toTree(): Uri = Uri.parse(this).let { DocumentsContract.buildDocumentUriUsingTree(it, DocumentsContract.getTreeDocumentId(it)) }

    /** Where a picked folder is, to know how much room there is. Null when it is not on the phone or a card. */
    private fun placeOf(folder: Uri): File? {
        if (folder.authority != ON_THIS_PHONE) return null
        val volume = DocumentsContract.getTreeDocumentId(folder).substringBefore(':')
        return if (volume == PRIMARY) Environment.getExternalStorageDirectory() else File("/storage/$volume").takeIf { it.exists() }
    }

    private fun copy(from: File, to: Uri) {
        val out = resolver.openOutputStream(to, "w") ?: throw IOException("Android did not open $to")
        out.use { from.inputStream().use { input -> input.copyTo(it, BLOCK) } }
    }

    private inline fun orElse(undo: () -> Unit, work: () -> Unit) {
        try {
            work()
        } catch (problem: Exception) {
            undo()
            throw problem
        }
    }

    companion object {
        /** In the phone's own storage. */
        const val USUAL = "Movies/SwayDown"

        /** Where picking another one begins. */
        val BEGIN: Uri = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Movies")
        private const val ENDING = ".mkv"
        private const val MKV = "video/x-matroska"
        private const val PRIMARY = "primary"
        private const val ON_THIS_PHONE = "com.android.externalstorage.documents"
        private const val BLOCK = 1 shl 20
        private const val TURNS = 5
    }
}
