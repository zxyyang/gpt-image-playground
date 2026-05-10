export type DownloadableImage = {
    path: string;
    filename: string;
};

function getDownloadName(filename: string, fallbackIndex?: number) {
    if (filename) return filename;
    return `gpt-image-${fallbackIndex ?? Date.now()}.png`;
}

export async function downloadImage(image: DownloadableImage, fallbackIndex?: number) {
    const response = await fetch(image.path);
    if (!response.ok) {
        throw new Error(`下载图片失败：${response.statusText}`);
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = getDownloadName(image.filename, fallbackIndex);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
}

export async function downloadImages(images: DownloadableImage[]) {
    for (let index = 0; index < images.length; index++) {
        await downloadImage(images[index], index + 1);
        if (images.length > 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 120));
        }
    }
}
