package io.bridgerdroid.app.modules

import android.content.ContentResolver
import android.content.ContentUris
import android.content.Context
import android.database.ContentObserver
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Size
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.GalleryActionKind
import io.bridgerdroid.app.proto.GalleryActionRequest
import io.bridgerdroid.app.proto.GalleryActionResponse
import io.bridgerdroid.app.proto.GalleryAlbum
import io.bridgerdroid.app.proto.GalleryItem
import io.bridgerdroid.app.proto.GalleryListRequest
import io.bridgerdroid.app.proto.GalleryListResponse
import io.bridgerdroid.app.proto.GalleryThumbRequest
import io.bridgerdroid.app.proto.GalleryThumbResponse
import io.bridgerdroid.app.proto.MediaKind
import io.bridgerdroid.app.proto.ScreenshotEvent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream

class GalleryModule(
    private val context: Context,
    private val session: SessionClient,
    private val transfer: TransferModule
) {
    private var inboundJob: Job? = null
    private var screenshotObserver: ContentObserver? = null
    private var lastScreenshotId: Long = -1L

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                when {
                    env.hasGalleryListReq() -> handleList(scope, env.galleryListReq)
                    env.hasGalleryThumbReq() -> handleThumbs(scope, env.galleryThumbReq)
                    env.hasGalleryActionReq() -> handleAction(scope, env.galleryActionReq)
                }
            }
        }
        registerScreenshotObserver(scope)
        DiagnosticsLog.info("Gallery", "MediaStore GalleryModule active")
    }

    fun stop() {
        inboundJob?.cancel()
        inboundJob = null
        screenshotObserver?.let {
            runCatching { context.contentResolver.unregisterContentObserver(it) }
        }
        screenshotObserver = null
    }

    private fun registerScreenshotObserver(scope: CoroutineScope) {
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean, uri: Uri?) {
                scope.launch(Dispatchers.IO) {
                    checkLatestScreenshot(scope)
                }
            }
        }
        screenshotObserver = observer
        runCatching {
            context.contentResolver.registerContentObserver(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                true,
                observer
            )
        }
    }

    private fun checkLatestScreenshot(scope: CoroutineScope) {
        runCatching {
            val proj = arrayOf(
                MediaStore.Images.Media._ID,
                MediaStore.Images.Media.DISPLAY_NAME,
                MediaStore.Images.Media.MIME_TYPE,
                MediaStore.Images.Media.SIZE,
                MediaStore.Images.Media.WIDTH,
                MediaStore.Images.Media.HEIGHT,
                MediaStore.Images.Media.DATE_MODIFIED,
                MediaStore.Images.Media.BUCKET_ID,
                MediaStore.Images.Media.BUCKET_DISPLAY_NAME
            )
            val queryArgs = Bundle().apply {
                putString(
                    ContentResolver.QUERY_ARG_SQL_SELECTION,
                    "${MediaStore.Images.Media.BUCKET_DISPLAY_NAME} LIKE ?"
                )
                putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, arrayOf("%Screenshot%"))
                putString(
                    ContentResolver.QUERY_ARG_SQL_SORT_ORDER,
                    "${MediaStore.Images.Media.DATE_MODIFIED} DESC"
                )
                putInt(ContentResolver.QUERY_ARG_LIMIT, 1)
            }
            context.contentResolver.query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                proj,
                queryArgs,
                null
            )?.use { c ->
                if (c.moveToFirst()) {
                    val id = c.getLong(0)
                    if (id == lastScreenshotId) return
                    val isFirst = lastScreenshotId == -1L
                    lastScreenshotId = id
                    if (isFirst) return

                    val item = GalleryItem.newBuilder()
                        .setMediaId("img_$id")
                        .setFilename(c.getString(1).orEmpty())
                        .setMimeType(c.getString(2).orEmpty())
                        .setKind(MediaKind.MEDIA_IMAGE)
                        .setSizeBytes(c.getLong(3))
                        .setWidth(c.getInt(4))
                        .setHeight(c.getInt(5))
                        .setDateModifiedSec(c.getLong(6))
                        .setBucketId(c.getString(7).orEmpty())
                        .setBucketName(c.getString(8).orEmpty())
                        .build()

                    val preview = loadWebpThumbnail("img_$id", 360)
                    session.sendEnvelope(scope) {
                        setScreenshotEvent(
                            ScreenshotEvent.newBuilder()
                                .setItem(item)
                                .apply {
                                    if (preview != null) previewWebp = ByteString.copyFrom(preview)
                                }
                        )
                    }
                    DiagnosticsLog.info("Gallery", "Pushed instant screenshot ${item.filename}")
                }
            }
        }
    }

    private fun handleList(scope: CoroutineScope, req: GalleryListRequest) {
        val allItems = mutableListOf<GalleryItem>()
        val albumCounts = LinkedHashMap<String, Triple<String, Int, String>>()

        runCatching {
            queryMediaCollection(
                uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                isVideo = false,
                bucketFilter = req.bucketId,
                outItems = allItems,
                albumCounts = albumCounts
            )
            queryMediaCollection(
                uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                isVideo = true,
                bucketFilter = req.bucketId,
                outItems = allItems,
                albumCounts = albumCounts
            )
        }.onFailure { err ->
            DiagnosticsLog.warn("Gallery", "MediaStore query failed (grant Photos permission): ${err.message}")
        }

        allItems.sortByDescending { it.dateModifiedSec }
        val offset = req.offset.coerceAtLeast(0)
        val limit = if (req.limit <= 0) 60 else req.limit.coerceAtMost(200)
        val page = if (offset >= allItems.size) emptyList() else allItems.subList(
            offset,
            (offset + limit).coerceAtMost(allItems.size)
        )

        val builder = GalleryListResponse.newBuilder()
            .addAllItems(page)
            .setTotalCount(allItems.size)

        if (req.includeAlbums) {
            albumCounts.entries.forEach { (bucketId, info) ->
                builder.addAlbums(
                    GalleryAlbum.newBuilder()
                        .setBucketId(bucketId)
                        .setName(info.first)
                        .setItemCount(info.second)
                        .setCoverMediaId(info.third)
                )
            }
        }

        session.sendEnvelope(scope) { setGalleryListRes(builder) }
        DiagnosticsLog.info("Gallery", "Sent ${page.size}/${allItems.size} items to PC")
    }

    private fun queryMediaCollection(
        uri: Uri,
        isVideo: Boolean,
        bucketFilter: String,
        outItems: MutableList<GalleryItem>,
        albumCounts: MutableMap<String, Triple<String, Int, String>>
    ) {
        val idCol = MediaStore.MediaColumns._ID
        val nameCol = MediaStore.MediaColumns.DISPLAY_NAME
        val mimeCol = MediaStore.MediaColumns.MIME_TYPE
        val sizeCol = MediaStore.MediaColumns.SIZE
        val wCol = MediaStore.MediaColumns.WIDTH
        val hCol = MediaStore.MediaColumns.HEIGHT
        val modCol = MediaStore.MediaColumns.DATE_MODIFIED
        val bIdCol = MediaStore.MediaColumns.BUCKET_ID
        val bNameCol = MediaStore.MediaColumns.BUCKET_DISPLAY_NAME
        val durCol = if (isVideo) MediaStore.Video.Media.DURATION else null

        val proj = buildList {
            add(idCol); add(nameCol); add(mimeCol); add(sizeCol)
            add(wCol); add(hCol); add(modCol); add(bIdCol); add(bNameCol)
            if (durCol != null) add(durCol)
        }.toTypedArray()

        context.contentResolver.query(uri, proj, null, null, "$modCol DESC")?.use { c ->
            while (c.moveToNext()) {
                val id = c.getLong(0)
                val mediaId = if (isVideo) "vid_$id" else "img_$id"
                val bucketId = c.getString(7).orEmpty()
                val bucketName = c.getString(8).orEmpty().ifBlank { "Gallery" }
                val prev = albumCounts[bucketId]
                albumCounts[bucketId] = if (prev == null) {
                    Triple(bucketName, 1, mediaId)
                } else {
                    Triple(prev.first, prev.second + 1, prev.third)
                }
                if (bucketFilter.isNotBlank() && bucketFilter != bucketId) continue

                outItems.add(
                    GalleryItem.newBuilder()
                        .setMediaId(mediaId)
                        .setFilename(c.getString(1).orEmpty())
                        .setMimeType(c.getString(2).orEmpty())
                        .setKind(if (isVideo) MediaKind.MEDIA_VIDEO else MediaKind.MEDIA_IMAGE)
                        .setSizeBytes(c.getLong(3))
                        .setWidth(c.getInt(4))
                        .setHeight(c.getInt(5))
                        .setDurationMs(if (durCol != null) c.getLong(9) else 0L)
                        .setDateModifiedSec(c.getLong(6))
                        .setBucketId(bucketId)
                        .setBucketName(bucketName)
                        .build()
                )
            }
        }
    }

    private fun handleThumbs(scope: CoroutineScope, req: GalleryThumbRequest) {
        val sz = req.sizePx.coerceIn(120, 512)
        for (mediaId in req.mediaIdsList) {
            val bytes = loadWebpThumbnail(mediaId, sz) ?: continue
            session.sendEnvelope(scope) {
                setGalleryThumbRes(
                    GalleryThumbResponse.newBuilder()
                        .setMediaId(mediaId)
                        .setWebpBytes(ByteString.copyFrom(bytes))
                )
            }
        }
    }

    private fun handleAction(scope: CoroutineScope, req: GalleryActionRequest) {
        val uri = mediaUriForId(req.mediaId)
        if (uri == null) {
            session.sendEnvelope(scope) {
                setGalleryActionRes(
                    GalleryActionResponse.newBuilder()
                        .setRequestId(req.requestId)
                        .setOk(false)
                        .setError("Invalid media ID")
                )
            }
            return
        }
        when (req.action) {
            GalleryActionKind.GALLERY_FETCH_FULL -> {
                val tid = transfer.sendContentUri(scope, uri, isDragStage = true, mediaId = req.mediaId)
                session.sendEnvelope(scope) {
                    setGalleryActionRes(
                        GalleryActionResponse.newBuilder()
                            .setRequestId(req.requestId)
                            .setOk(tid != null)
                            .setTransferId(tid.orEmpty())
                    )
                }
            }
            GalleryActionKind.GALLERY_DELETE -> {
                val ok = runCatching { context.contentResolver.delete(uri, null, null) > 0 }.getOrDefault(false)
                session.sendEnvelope(scope) {
                    setGalleryActionRes(
                        GalleryActionResponse.newBuilder()
                            .setRequestId(req.requestId)
                            .setOk(ok)
                            .setError(if (ok) "" else "Delete requires Android confirmation for external apps")
                    )
                }
            }
            else -> {
                session.sendEnvelope(scope) {
                    setGalleryActionRes(
                        GalleryActionResponse.newBuilder()
                            .setRequestId(req.requestId)
                            .setOk(true)
                    )
                }
            }
        }
    }

    private fun loadWebpThumbnail(mediaId: String, sizePx: Int): ByteArray? = runCatching {
        val uri = mediaUriForId(mediaId) ?: return null
        val bmp: Bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            context.contentResolver.loadThumbnail(uri, Size(sizePx, sizePx), null)
        } else {
            val rawId = mediaId.substringAfter("_").toLongOrNull() ?: return null
            @Suppress("DEPRECATION")
            MediaStore.Images.Thumbnails.getThumbnail(
                context.contentResolver,
                rawId,
                MediaStore.Images.Thumbnails.MINI_KIND,
                null
            ) ?: return null
        }
        val out = ByteArrayOutputStream()
        val fmt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        bmp.compress(fmt, 74, out)
        bmp.recycle()
        out.toByteArray()
    }.getOrNull()

    private fun mediaUriForId(mediaId: String): Uri? {
        val id = mediaId.substringAfter("_").toLongOrNull() ?: return null
        val base = if (mediaId.startsWith("vid_")) {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }
        return ContentUris.withAppendedId(base, id)
    }
}
