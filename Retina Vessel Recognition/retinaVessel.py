import cv2
import os
import numpy as np

def load_database(data_path):
    database = []
    for filename in os.listdir(data_path):
        img = cv2.imread(os.path.join(data_path, filename))
        database.append(img)
    return database

def enhance_contrast(img_gray):
    # Enhance contrast using CLAHE (Contrast Limited Adaptive Histogram Equalization)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced_img = clahe.apply(img_gray)
    return enhanced_img

def mask_image(database, dil_kernel=np.ones((13, 13), np.uint8)):
    masked_images = []
    
    for img in database:
        # Convert the image to grayscale
        img_gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        # Enhance contrast using CLAHE
        enhanced_img = enhance_contrast(img_gray)

        # Prepare a copy of the grayscale image for flood filling
        img_floodfill = enhanced_img.copy()

        # Flood fill from point (0,0) to remove black borders
        h, w = img_floodfill.shape[:2]
        floodfill_mask = np.zeros((h + 2, w + 2), np.uint8)
        cv2.floodFill(img_floodfill, floodfill_mask, (0, 0), 255)

        # Dilate the flood-filled region to cover pixels near the ROI
        dilated_mask = cv2.dilate(floodfill_mask, dil_kernel, iterations=1)

        # Invert the dilated mask and resize to match image dimensions
        inverted_mask = cv2.bitwise_not(dilated_mask)
        inverted_mask_resized = cv2.resize(inverted_mask, (img.shape[1], img.shape[0]))

        # Apply Gaussian blur
        blurred_img = cv2.GaussianBlur(enhanced_img, (7, 7), 0)

        # Adaptive thresholding
        adaptive_threshold = cv2.adaptiveThreshold(blurred_img, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 11, 2)

        # Perform bitwise AND operation (bitwise intersection)
        combined_mask = cv2.bitwise_and(adaptive_threshold, inverted_mask_resized)

        # Median blur
        median_blur = cv2.medianBlur(combined_mask, 5)

        # Morphological closing to connect vessel segments
        close_kernel = np.ones((3, 3), np.uint8)
        final_img = cv2.morphologyEx(median_blur, cv2.MORPH_CLOSE, close_kernel, iterations=1)

        

        # Append the processed mask to the list
        masked_images.append(final_img)

        # Display the final processed image using cv2.imshow
        # cv2.imshow("Final Processed Image", final_img)
        # cv2.waitKey(0)

    cv2.destroyAllWindows()  # Close all OpenCV windows after processing

    return masked_images

def get_skeleton(masked_images):
    skeleton_imgs = []
    skel_element = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))

    for img in masked_images:
        # Get connected components and statistics
        nb_components, output, stats, centroids = cv2.connectedComponentsWithStats(img, connectivity=8)
        sizes = stats[1:, -1]
        nb_components = nb_components - 1

        # Remove smaller objects (area < 500)
        img_filtered = np.zeros(output.shape, dtype=np.uint8)
        for i in range(1, nb_components + 1):
            if sizes[i - 1] >= 500:
                img_filtered[output == i] = 255

        # Initialize skeleton image
        skel = np.zeros(img_filtered.shape, np.uint8)

        # Skeletonization loop
        while True:
            # Perform morphological opening
            opened = cv2.morphologyEx(img_filtered, cv2.MORPH_OPEN, skel_element)
            temp = cv2.subtract(img_filtered, opened)
            eroded = cv2.erode(img_filtered, skel_element)
            skel = cv2.bitwise_or(skel, temp)
            img_filtered = eroded.copy()

            # Break loop if no more pixels remain
            if cv2.countNonZero(img_filtered) == 0:
                break

        # Store the skeleton image
        skeleton_imgs.append(skel)

    return skeleton_imgs
                        
if __name__ == "__main__":
    data_path = "RIDB"
    database = load_database(data_path)
    masked_images = mask_image(database)
    skeleton_images = get_skeleton(masked_images)

    for i in skeleton_images:
        cv2.imshow("Final Processed Image", i)
        cv2.waitKey(0)

    # Display or save the masked images
