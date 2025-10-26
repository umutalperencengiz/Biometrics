import os
import cv2
import numpy as np
from skimage.filters import gabor_kernel
from typing import Tuple

def remove_glare(image: np.ndarray) -> Tuple[np.ndarray, int, int]:
    H = cv2.calcHist([image], [0], None, [256], [0, 256])
    # plt.plot(H[150:])
    # plt.show()
    idx = np.argmax(H[150:]) + 151
    binary = cv2.threshold(image, idx, 255, cv2.THRESH_BINARY)[1]

    st3 = np.ones((3, 3), dtype="uint8")
    st7 = np.ones((7, 7), dtype="uint8")

    binary = cv2.morphologyEx(binary, cv2.MORPH_OPEN, st3)
    binary = cv2.morphologyEx(binary, cv2.MORPH_DILATE, st3, iterations=2)

    im_floodfill = binary.copy()

    h, w = im_floodfill.shape[:2]
    mask = np.zeros((h + 2, w + 2), np.uint8)

    cv2.floodFill(im_floodfill, mask, (0, 0), 255)

    im_floodfill_inv = cv2.bitwise_not(im_floodfill)
    im_out = binary | im_floodfill_inv
    im_out = cv2.morphologyEx(im_out, cv2.MORPH_DILATE, st7, iterations=1)
    _, _, stats, cents = cv2.connectedComponentsWithStats(im_out)
    cx, cy = 0, 0
    for st, cent in zip(stats, cents):
        if 1500 < st[4] < 3000:
            if 0.9 < st[2] / st[3] < 1.1:
                cx, cy = cent.astype(int)
                r = st[2] // 2
                cv2.circle(image, (cx, cy), r, (125, 125, 125), thickness=2)

    image = np.where(im_out, 64, image)
    image = cv2.medianBlur(image, 5)

    return image, cx, cy


def exploding_circles(image: np.ndarray, cx: int, cy: int, initial_radius_pupil: int, initial_radius_iris: int, step: int, angle_step: int) -> Tuple[Tuple[int, int, int], Tuple[int, int, int]]:
    max_brightness_change_pupil = 0
    max_brightness_change_iris = 0
    best_radius_pupil = initial_radius_pupil
    best_radius_iris = initial_radius_iris
    best_cx_pupil = cx
    best_cy_pupil = cy
    best_cx_iris = cx
    best_cy_iris = cy
    height, width = image.shape

    for i in range(cx - 1, cx + 3):
        for j in range(cy - 1, cy + 3):
            current_radius = initial_radius_pupil
            brightest_point = 0
            brightest_radius = initial_radius_pupil

            while current_radius < 200:
                brightness_sum = 0
                num_points = 0
                for angle in range(0, 360, angle_step):
                    x = int(i + current_radius * np.cos(np.radians(angle)))
                    y = int(j + current_radius * np.sin(np.radians(angle)))
                    brightness_sum += image[y, x]  # Assuming y comes first in indexing
                    num_points += 1

                mean_brightness = brightness_sum / num_points

                if mean_brightness > brightest_point:
                    brightest_point = mean_brightness
                    brightest_radius = current_radius

                current_radius += step

            brightness_change = brightest_point - image[j, i]
            if brightness_change > max_brightness_change_pupil:
                max_brightness_change_pupil = brightness_change
                best_radius_pupil = brightest_radius
                # Update the best pupil center coordinates
                best_cx_pupil = i
                best_cy_pupil = j
    # Iris detection
    for current_radius in range(initial_radius_iris - 1, initial_radius_iris + 3, step): 
        brightest_point_iris = 0
        brightest_radius_iris = initial_radius_iris

        for angle in range(0, 360, angle_step):
            angle_rad = np.radians(angle)
            brightness_sum = 0
            num_points = 0
            for r in range(current_radius):
                x = int(cx + r * np.cos(angle_rad))
                y = int(cy + r * np.sin(angle_rad))
                if 0 <= x < width and 0 <= y < height:
                    brightness_sum += image[int(y), int(x)]  # Convert coordinates to integers
                    num_points += 1

            mean_brightness = brightness_sum / num_points

            if mean_brightness > brightest_point_iris:
                brightest_point_iris = mean_brightness
                brightest_radius_iris = current_radius

        brightness_change_iris = brightest_point_iris - image[cy, cx]

        if brightness_change_iris > max_brightness_change_iris:
            max_brightness_change_iris = brightness_change_iris
            best_radius_iris = brightest_radius_iris
            # Update the best iris center coordinates
            best_cx_iris = cx # Update best_cx_iris
            best_cy_iris = cy

    return (best_cx_pupil, best_cy_pupil, best_radius_pupil), (best_cx_iris, best_cy_iris, best_radius_iris)
def encode_gabor(image: np.ndarray, cx: int, cy: int, pupil_radius: int, iris_radius: int) -> str:
    # Prepare Gabor filter bank
    kernels = []
    sigma = 2
    for theta in range(8):
        t = theta / 8. * np.pi
        kernel = gabor_kernel(0.15, theta=t, sigma_x=sigma, sigma_y=sigma)
        kernels.append(kernel)

    # Calculate sample points on the iris
    sample_points = []
    for alpha in np.linspace(0, 1, 9):
        for radius_interval in range(8):
            radius = int((1 - alpha) * pupil_radius + alpha * iris_radius)
            angle_interval = radius_interval * (np.pi / 8)
            for angle in [-angle_interval, angle_interval]:
                x = int(cx + radius * np.cos(angle))
                y = int(cy + radius * np.sin(angle))
                sample_points.append((x, y))

    # Apply Gabor filters and encode filter responses
    binary_code = ""
    for x, y in sample_points:
        patch = image[y-10:y+11, x-10:x+11]  # Assuming patch size of 21x21
        code = ""
        for kernel in kernels:
            real_part = cv2.filter2D(patch, cv2.CV_64F, np.real(kernel))
            imag_part = cv2.filter2D(patch, cv2.CV_64F, np.imag(kernel))
            if np.mean(real_part) > 0:
                code += "1"
            else:
                code += "0"
            if np.mean(imag_part) > 0:
                code += "1"
            else:
                code += "0"
        binary_code += code

    return binary_code
def apply_encoded_gabor_to_binary(binary_image: np.ndarray, binary_code: str, cx: int, cy: int, pupil_radius: int, iris_radius: int) -> np.ndarray:
    # Determine the size of the binary image
    height, width = binary_image.shape

    # Prepare Gabor filter bank
    kernels = []
    sigma = 2
    for theta in range(8):
        t = theta / 8. * np.pi
        kernel = gabor_kernel(0.15, theta=t, sigma_x=sigma, sigma_y=sigma)
        kernels.append(kernel)

    # Calculate sample points on the iris
    sample_points = []
    for alpha in np.linspace(0, 1, 9):
        for radius_interval in range(8):
            radius = int((1 - alpha) * pupil_radius + alpha * iris_radius)
            angle_interval = radius_interval * (np.pi / 8)
            for angle in [-angle_interval, angle_interval]:
                x = int(cx + radius * np.cos(angle))
                y = int(cy + radius * np.sin(angle))
                sample_points.append((x, y))

    # Apply Gabor filters and overlay filter responses onto the binary image
    for idx, (x, y) in enumerate(sample_points):
        if binary_code[idx] == '1':  # Apply Gabor feature only if the corresponding bit is 1
            patch = np.zeros((21, 21), dtype=np.uint8)  # Assuming patch size of 21x21
            for kernel in kernels:
                real_part = cv2.filter2D(patch, cv2.CV_64F, np.real(kernel))
                imag_part = cv2.filter2D(patch, cv2.CV_64F, np.imag(kernel))
                if np.mean(real_part) > 0:
                    binary_image[y-10:y+11, x-10:x+11] = 255  # Set pixel to white for '1' in the real part
                if np.mean(imag_part) > 0:
                    binary_image[y-10:y+11, x-10:x+11] = 0   # Set pixel to black for '1' in the imaginary partr
    return binary_image
def compute_iris_code(image):
    # Remove glare and detect pupil and iris boundaries
    img_no_glare, cx, cy = remove_glare(image)
    (cx_pupil, cy_pupil, pupil_radius), (cx_iris, cy_iris, iris_radius) = exploding_circles(img_no_glare, cx, cy, initial_radius_pupil=250, initial_radius_iris=62,  step=4, angle_step=4)
    
    # Encode Gabor features
    binary_code = encode_gabor(img_no_glare, cx_iris, cy_iris, pupil_radius, iris_radius)
    # Return the binary code as the iris code
    return binary_code
def compute_hamming_distance(code1, code2):
    if len(code1) != len(code2):
        raise ValueError("Binary codes must have the same length")

    # Calculate the number of differing bits
    distance = sum(bit1 != bit2 for bit1, bit2 in zip(code1, code2))
    
    # Normalize the distance to a percentage
    normalized_distance = distance / len(code1)
    
    return normalized_distance
def load_database(data_path):
    database = {}
    for filename in os.listdir(data_path):
        img = cv2.imread(os.path.join(data_path, filename), cv2.IMREAD_GRAYSCALE)
        iris_code = compute_iris_code(img)
        person_id = filename.split("_")[0]  # Extract person ID from filename
        if person_id in database:
            database[person_id].append(iris_code)
        else:
            database[person_id] = [iris_code]
    return database
def identify_person(database, test_image, threshold=0.2):
    test_code = compute_iris_code(test_image)
    min_distance = None  # Initialize min_distance to None
    
    min_person = None

    for person_id, iris_codes in database.items():
        for iris_code in iris_codes:
            distance = compute_hamming_distance(test_code, iris_code)
            if min_distance is None or distance < min_distance:
                min_distance = distance
                min_person = person_id

    if min_distance is not None and min_distance < threshold:
        print(f"Identification correct - person {min_person} with distance {min_distance}")
        return min_person
    else:
        print("Person not present in database")
        return None

def main(data_path: str,data_path_test) -> None:
    # Get files from data path
    database = load_database(data_path)
    filename_list = [f for f in os.listdir(data_path_test) if os.path.isfile(os.path.join(data_path_test, f))]
    
    for filename in filename_list:
        # Read image
        img = cv2.imread(os.path.join(data_path_test, filename),cv2.IMREAD_GRAYSCALE)
        identify_person(database,img)
    

    filename_list = [
        f for f in os.listdir(data_path) if os.path.isfile(os.path.join(data_path, f))
    ]
    
    for filename in filename_list:
        # Read image
        img = cv2.imread(os.path.join(data_path, filename))
        
        # Convert to gray
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        
    
    
        # Remove glare
        img_no_glare, x, y = remove_glare(gray)
        
        
        (cx_pupil, cy_pupil, pupil_radius),(cx_iris, cy_iris, iris_radius) = exploding_circles(img_no_glare, x, y,initial_radius_pupil=250, initial_radius_iris=62,  step=4, angle_step=4)
        
        # Draw the detected circles
        cv2.circle(img, (cx_pupil, cy_pupil), pupil_radius, (0, 255, 0), 2)  # Pupil circle on original image
        cv2.circle(img_no_glare, (cx_pupil, cy_pupil), pupil_radius, (0, 255, 0), 2)  # Pupil circle on image without glare
        cv2.circle(gray, (cx_pupil, cy_pupil), pupil_radius, (0, 255, 0), 2)  # Pupil circle on grayscale image

        cv2.circle(img, (cx_iris, cy_iris), iris_radius, (0, 0, 255), 2)  # Iris circle on original image
        cv2.circle(img_no_glare, (cx_iris, cy_iris), iris_radius, (0, 0, 255), 2)  # Iris circle on image without glare
        cv2.circle(gray, (cx_iris, cy_iris), iris_radius, (0, 0, 255), 2)  # Iris circle on grayscale image

        cv2.imshow("Original image", img)
        cv2.imshow("Gray", gray)
        cv2.imshow("No glare", img_no_glare)
        key = cv2.waitKey()
        if key == ord("x"):
            break

        # Gabor filters
        binary_code = encode_gabor(img_no_glare, cx_iris, cy_iris, pupil_radius, iris_radius)
        binary_image_with_gabor = apply_encoded_gabor_to_binary(img_no_glare.copy(), binary_code, cx_iris, cy_iris, pupil_radius, iris_radius)
        
        # Display the binary image with Gabor features applied
        cv2.imshow("Binary Image with Gabor Features", binary_image_with_gabor)
        cv2.waitKey(0)
        cv2.destroyAllWindows()
        # TODO


        cv2.imshow("Original image", img)
        cv2.imshow("Gray", gray)
        cv2.imshow("No glare", img_no_glare)
        key = cv2.waitKey()
        if key == ord("x"):
            break
        

if __name__ == "__main__":
    data_path = "./iris_database_train"
    data_path_test = "./iris_database_test"
    main(data_path,data_path_test)
