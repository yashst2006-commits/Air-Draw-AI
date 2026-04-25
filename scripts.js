// Get elements from the page
const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const drawingCanvas = document.getElementById("drawingCanvas");
const drawingCtx = drawingCanvas.getContext("2d");
const statusText = document.getElementById("status");

const clearButton = document.getElementById("clearButton");
const colorPicker = document.getElementById("colorPicker");
const brushSize = document.getElementById("brushSize");
const brushSizeText = document.getElementById("brushSizeText");
const saveButton = document.getElementById("saveButton");

// Store the last index finger position so each new point can connect to it
let previousX = null;
let previousY = null;

// Smoothing settings for steadier drawing
const smoothingAmount = 0.7;
const minimumMovement = 3;
const interpolationDistance = 4;

// New drawing settings controlled by the color picker and slider
let drawingColor = colorPicker.value;
let drawingSize = brushSize.value;

// Clear the whole drawing canvas
function clearCanvas() {
    drawingCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    previousX = null;
    previousY = null;
}

// Save only the drawing canvas as a PNG image
function saveDrawing() {
    const imageData = drawingCanvas.toDataURL("image/png");
    const downloadLink = document.createElement("a");

    downloadLink.href = imageData;
    downloadLink.download = "hand-drawing.png";
    downloadLink.click();
}

// Update drawing settings when the new controls change
clearButton.addEventListener("click", clearCanvas);

colorPicker.addEventListener("input", () => {
    drawingColor = colorPicker.value;
});

brushSize.addEventListener("input", () => {
    drawingSize = brushSize.value;
    brushSizeText.textContent = brushSize.value;
});

saveButton.addEventListener("click", saveDrawing);

// Create a MediaPipe Hands object
const hands = new Hands({
    // Tell MediaPipe where to load its files from
    locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
    }
});

// Set basic options for hand detection
hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6
});

// This function runs every time MediaPipe returns results
hands.onResults((results) => {
    // Clear old hand landmarks from the overlay canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // If at least one hand is found, draw it
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        for (const landmarks of results.multiHandLandmarks) {
            const indexTip = landmarks[8];
            const indexFingerIsUp = landmarks[8].y < landmarks[6].y;
            const middleFingerIsUp = landmarks[12].y < landmarks[10].y;
            const twoFingersAreUp = indexFingerIsUp && middleFingerIsUp;

            const currentX = indexTip.x * drawingCanvas.width;
            const currentY = indexTip.y * drawingCanvas.height;

            // Draw only when the index finger is up.
            // Stop drawing when both index and middle fingers are up.
            if (indexFingerIsUp && !twoFingersAreUp) {
                statusText.textContent = "Drawing";

                if (previousX !== null && previousY !== null) {
                    // Low-pass filter: blend the old point with the new point to reduce jitter
                    const smoothX = previousX * smoothingAmount + currentX * (1 - smoothingAmount);
                    const smoothY = previousY * smoothingAmount + currentY * (1 - smoothingAmount);
                    const distanceX = smoothX - previousX;
                    const distanceY = smoothY - previousY;
                    const distance = Math.sqrt(distanceX * distanceX + distanceY * distanceY);

                    // Ignore tiny movements so small hand tracking noise does not create shaky marks
                    if (distance > minimumMovement) {
                        // Draw extra Bezier curve points to avoid gaps during fast movement
                        const steps = Math.ceil(distance / interpolationDistance);

                        drawingCtx.beginPath();
                        drawingCtx.moveTo(previousX, previousY);

                        let lastX = previousX;
                        let lastY = previousY;

                        for (let i = 1; i <= steps; i++) {
                            const progress = i / steps;
                            const nextX = previousX + distanceX * progress;
                            const nextY = previousY + distanceY * progress;
                            const middleX = (lastX + nextX) / 2;
                            const middleY = (lastY + nextY) / 2;

                            // Bezier smoothing: curve toward the middle point instead of drawing sharp straight lines
                            drawingCtx.quadraticCurveTo(lastX, lastY, middleX, middleY);

                            lastX = nextX;
                            lastY = nextY;
                        }

                        drawingCtx.quadraticCurveTo(lastX, lastY, smoothX, smoothY);

                        drawingCtx.strokeStyle = drawingColor;
                        drawingCtx.lineWidth = drawingSize;
                        drawingCtx.lineCap = "round";
                        drawingCtx.lineJoin = "round";
                        drawingCtx.stroke();

                        previousX = smoothX;
                        previousY = smoothY;
                    }
                } else {
                    // Start a new stroke from the current finger position
                    previousX = currentX;
                    previousY = currentY;
                }
            } else {
                statusText.textContent = twoFingersAreUp ? "Two fingers up. Drawing paused." : "Raise index finger to draw.";
                previousX = null;
                previousY = null;
            }

            // Draw hand connections (lines between points)
            drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
                color: "#00BFA5",
                lineWidth: 3
            });

            // Draw all hand landmark points
            drawLandmarks(ctx, landmarks, {
                color: "#FF1744",
                lineWidth: 1,
                radius: 4
            });

            // Highlight the index finger tip clearly
            ctx.beginPath();
            ctx.arc(
                indexTip.x * canvas.width,
                indexTip.y * canvas.height,
                10,
                0,
                2 * Math.PI
            );
            ctx.fillStyle = "#FFD600";
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = "#000000";
            ctx.stroke();
        }
    } else {
        statusText.textContent = "No hand detected";
        previousX = null;
        previousY = null;
    }
});

// Ask for webcam access using getUserMedia
async function startCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
        });

        // Show the webcam stream inside the video element
        video.srcObject = stream;

        // Wait until the video knows its size
        video.addEventListener("loadedmetadata", () => {
            // Match canvas size to the real video size
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            drawingCanvas.width = video.videoWidth;
            drawingCanvas.height = video.videoHeight;

            statusText.textContent = "Camera started. Show your hand to the webcam.";

            // Start sending video frames to MediaPipe
            detectHands();
        });
    } catch (error) {
        // Handle common webcam permission and device errors
        if (error.name === "NotAllowedError") {
            statusText.textContent = "Camera permission was denied. Please allow webcam access.";
        } else if (error.name === "NotFoundError") {
            statusText.textContent = "No webcam was found on this device.";
        } else {
            statusText.textContent = "Could not access webcam: " + error.message;
        }
    }
}

// Send each video frame to MediaPipe for hand tracking
async function detectHands() {
    // Make sure enough video data is available before processing
    if (video.readyState >= 2) {
        await hands.send({ image: video });
    }

    // Keep checking the next frame
    requestAnimationFrame(detectHands);
}

// Check browser support before starting
if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    startCamera();
} else {
    statusText.textContent = "Your browser does not support getUserMedia.";
}
