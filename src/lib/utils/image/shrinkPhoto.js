/** Longest side of an uploaded photo. Enough to read a printed page. */
const MAX_SIDE = 2048

/** Files this small are sent as they are. */
const SMALL_FILE_BYTES = 1024 * 1024

/**
 * Shrink a photo in the browser before upload. Phone photos are often 3-5 MB each, so a few
 * together go over the server's upload limit. Also turns the photo upright.
 *
 * @param {File} file
 * @returns {Promise<Blob>} A smaller JPEG, or the original file if it is already small or the
 *   browser can't read it.
 */
export async function shrinkPhoto(file) {
	if (file.size <= SMALL_FILE_BYTES) return file
	try {
		const bitmap = await createImageBitmap(file)
		const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
		const canvas = document.createElement('canvas')
		canvas.width = Math.round(bitmap.width * scale)
		canvas.height = Math.round(bitmap.height * scale)

		const context = canvas.getContext('2d')
		context.fillStyle = '#ffffff' // JPEG has no transparency
		context.fillRect(0, 0, canvas.width, canvas.height)
		context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
		bitmap.close()

		/** @type {Blob | null} */
		const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
		return blob && blob.size < file.size ? blob : file
	} catch (error) {
		console.warn('Could not shrink photo, uploading the original:', error)
		return file
	}
}
