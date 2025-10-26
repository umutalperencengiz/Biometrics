import cv2
import os





if __name__ == "__main__":
    directory = "iris_database_train"
    
    for filename in os.listdir(directory):
        if filename.endswith('.png'): 
            # Read the image
            img_path = os.path.join(directory, filename)
            img = cv2.imread(img_path, cv2.IMREAD_GRAYSCALE)
            hist = cv2.calcHist([img], [0], None, [256], [0, 256])
            

            
            
