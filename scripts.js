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
let previousEraserSize = 20;
let movePrevX = null;
let movePrevY = null;

// Smoothing settings for steadier drawing
const smoothingAmount = 0.7;
const minimumMovement = 3;
const interpolationDistance = 4;

// New drawing settings controlled by the color picker and slider
let drawingColor = colorPicker.value;
let drawingSize = parseInt(brushSize.value);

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
    drawingSize = parseInt(brushSize.value);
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

            // Finger detection: a finger is "up" when its tip is above its joint.
            const indexFingerIsUp = landmarks[8].y < landmarks[6].y;
            const middleFingerIsUp = landmarks[12].y < landmarks[10].y;
            const ringFingerIsUp = landmarks[16].y < landmarks[14].y;
            const pinkyFingerIsUp = landmarks[20].y < landmarks[18].y;

            // Mode switching: move mode is checked first so it overrides drawing and erasing.
            // Then check three fingers before two fingers to avoid gesture conflicts.
            let mode = "none";
            if (indexFingerIsUp && pinkyFingerIsUp && !middleFingerIsUp && !ringFingerIsUp) {
                mode = "move";
            } else if (indexFingerIsUp && middleFingerIsUp && ringFingerIsUp) {
                mode = "erase";
            } else if (indexFingerIsUp && middleFingerIsUp) {
                mode = "pause";
            } else if (indexFingerIsUp) {
                mode = "draw";
            }

            const currentX = indexTip.x * drawingCanvas.width;
            const currentY = indexTip.y * drawingCanvas.height;
            let dynamicEraserSize = previousEraserSize;

            if (mode === "erase") {
                const ringTip = landmarks[16];
                const ringX = ringTip.x * drawingCanvas.width;
                const ringY = ringTip.y * drawingCanvas.height;

                // Distance between index tip and ring tip controls the eraser size.
                const fingerDistanceX = currentX - ringX;
                const fingerDistanceY = currentY - ringY;
                const fingerDistance = Math.sqrt(fingerDistanceX * fingerDistanceX + fingerDistanceY * fingerDistanceY);

                // Map the finger distance to a useful eraser range, then keep it between 5px and 50px.
                const minimumEraserSize = 5;
                const maximumEraserSize = 50;
                const mappedEraserSize = Math.min(maximumEraserSize, Math.max(minimumEraserSize, fingerDistance * 0.5));

                // Smooth the eraser size so it does not jump suddenly between frames.
                dynamicEraserSize = previousEraserSize * 0.7 + mappedEraserSize * 0.3;
                previousEraserSize = dynamicEraserSize;
            }

            if (mode === "move") {
                statusText.textContent = "Move Mode";

                // Reset drawing points so moving the canvas does not create unwanted lines.
                previousX = null;
                previousY = null;

                if (movePrevX !== null && movePrevY !== null) {
                    // Movement calculation: compare the current index finger position to the previous one.
                    const dx = currentX - movePrevX;
                    const dy = currentY - movePrevY;

                    // Canvas shifting: copy the full drawing, clear it, then place it at the new offset.
                    const imageData = drawingCtx.getImageData(0, 0, drawingCanvas.width, drawingCanvas.height);
                    drawingCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
                    drawingCtx.putImageData(imageData, dx, dy);
                }

                movePrevX = currentX;
                movePrevY = currentY;
            } else if (mode === "draw" || mode === "erase") {
                movePrevX = null;
                movePrevY = null;
                statusText.textContent = mode === "erase" ? "Erasing" : "Drawing";

                // Draw mode adds strokes. Erase mode removes existing strokes.
                drawingCtx.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";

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
                        drawingCtx.lineWidth = mode === "erase" ? dynamicEraserSize : drawingSize;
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
                movePrevX = null;
                movePrevY = null;
                statusText.textContent = mode === "pause" ? "Drawing paused" : "Raise index finger to draw.";

                // Reset the previous point so drawing does not jump after pausing.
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

            if (mode === "erase") {
                // Visual eraser indicator: show the current eraser size at the index finger tip.
                ctx.beginPath();
                ctx.arc(
                    indexTip.x * canvas.width,
                    indexTip.y * canvas.height,
                    dynamicEraserSize / 2,
                    0,
                    2 * Math.PI
                );
                ctx.fillStyle = "transparent";
                ctx.strokeStyle = "rgba(0, 255, 255, 0.75)";
                ctx.lineWidth = 3;
                ctx.stroke();
            }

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
