import csv
import random
from sklearn.mixture import GaussianMixture
from sklearn.preprocessing import StandardScaler
from sklearn.metrics.pairwise import manhattan_distances
import numpy as np
def load_data(file_path):
    feature_vectors = {}
    
    with open(file_path, 'r') as file:
        csv_reader = csv.DictReader(file)
        
        for row in csv_reader:
            subject_id = row['subject']
            if subject_id not in feature_vectors:
                feature_vectors[subject_id] = {'KD': [], 'DDKL': [], 'UUKL': []}
            
            # Extract KD, DDKL, and UUKL values
            kd_values = [float(row[col]) for col in row if col.startswith('H.')]
            ddkl_values = [float(row[col]) for col in row if col.startswith('DD.')]
            uukl_values = []
            for col in row:
                if col.startswith('UD.') :
                    key_number = col.split('.')[1]
                    h_key = 'H.' + key_number
                    if h_key in row:
                        uukl_value = float(row[col]) + float(row[h_key])
                        uukl_values.append(uukl_value)
            
            # Store the feature vectors in the nested dictionaries
            feature_vectors[subject_id]['KD'].append(kd_values)
            feature_vectors[subject_id]['DDKL'].append(ddkl_values)
            feature_vectors[subject_id]['UUKL'].append(uukl_values)
    
    return feature_vectors

def split_data(feature_vectors, train_size=0.8):
    train_data = {}
    test_data = {}

    for subject_id, features in feature_vectors.items():
        train_data[subject_id] = {'KD': [], 'DDKL': [], 'UUKL': []}
        test_data[subject_id] = {'KD': [], 'DDKL': [], 'UUKL': []}

        for feature_type, vectors in features.items():
            num_vectors = len(vectors)
            train_count = int(train_size * num_vectors)
            
            indices = list(range(num_vectors))
            random.shuffle(indices)
            
            train_indices = indices[:train_count]
            test_indices = indices[train_count:]
            
            train_data[subject_id][feature_type] = [vectors[i] for i in train_indices]
            test_data[subject_id][feature_type] = [vectors[i] for i in test_indices]
    return train_data, test_data

def calculate_loom_threshold(train_data):
    best_thresholds = {}
    gmm_models = {subject_id: {} for subject_id in train_data.keys()}  # Initialize gmm_models properly
    for subject_id, subject_data in train_data.items():
        best_thresholds[subject_id] = {'KD': None, 'DDKL': None, 'UUKL': None}
        
        for feature_type in ['KD', 'DDKL', 'UUKL']:
            vectors = np.array(subject_data[feature_type])
            N = int(len(vectors)/3.2)
            log_likelihoods = np.zeros(N)

            for i in range(N):
                # Leave-one-out: one vector left out as test_vector, rest as train_vectors
                train_vectors = np.delete(vectors, i, axis=0)
                test_vector = vectors[i].reshape(1, -1)

                # Train GMM on train_vectors
                gmm = GaussianMixture(n_components=5)
                gmm.fit(train_vectors)
                # Calculate log-likelihood of the left-out vector
                log_likelihoods[i] = gmm.score(test_vector)
            
            # Mean and standard deviation of log-likelihoods
            LL = np.mean(log_likelihoods)
            sigma = np.std(log_likelihoods)
            # Filter log-likelihoods within 3 standard deviations from the mean
            filtered_log_likelihoods = log_likelihoods[np.abs(log_likelihoods - LL) < 3 * sigma]
            # Threshold is the minimum of the filtered log-likelihoods
            threshold = np.min(filtered_log_likelihoods)
            gmm_models[subject_id][feature_type] = gmm  # Save the trained GMM
            best_thresholds[subject_id][feature_type] = threshold
    return best_thresholds, gmm_models

def test_gmm_models(test_data, gmm_models, loom_thresholds):
    feature_types = ['KD', 'DDKL', 'UUKL']
    total_errors = {ft: 0 for ft in feature_types}
    correct_predictions = {ft: 0 for ft in feature_types}
    total_predictions = {ft: 0 for ft in feature_types}
    
    for subject_id, features in test_data.items():
        for feature_type in feature_types:
            for feature_vector in features[feature_type]:
                highest_score = float('-inf')
                predicted_person = None
                
                for person_id, gmm_model in gmm_models.items():
                    gmm_model_for_person = gmm_model[feature_type]
                    loom_threshold_for_person = loom_thresholds[person_id][feature_type]
                    
                    score = gmm_model_for_person.score([feature_vector])
                    
                    if score >= loom_threshold_for_person:
                        if score > highest_score:
                            highest_score = score
                            predicted_person = person_id
                
                if predicted_person and predicted_person != subject_id:
                    total_errors[feature_type] += 1
                elif predicted_person == subject_id:
                    correct_predictions[feature_type] += 1
                
                total_predictions[feature_type] += 1
    
    average_errors = {ft: total_errors[ft] / total_predictions[ft] for ft in feature_types}
    accuracies = {ft: (correct_predictions[ft] / total_predictions[ft]) * 100 for ft in feature_types}
    
    overall_average_error = sum(total_errors.values()) / sum(total_predictions.values())
    overall_accuracy = (sum(correct_predictions.values()) / sum(total_predictions.values())) * 100
    
    return average_errors, accuracies, overall_average_error, overall_accuracy



if __name__ == "__main__":
    path = "DSL-StrongPasswordData.csv"
    feature_vectors = load_data(path)
    train_data, test_data = split_data(feature_vectors)
    # Calculate loom thresholds using training data
    loom_thresholds,gmm_models = calculate_loom_threshold(train_data)
    # Test GMM models using test data and calculated thresholds
    average_errors, accuracies, overall_average_error, overall_accuracy = test_gmm_models(test_data, gmm_models, loom_thresholds)
    
    print("Results for each feature type:")
    for feature_type in average_errors:
        print(f"Feature Type: {feature_type}")
        print(f"Average Error: {average_errors[feature_type]}")
        print(f"Accuracy: {accuracies[feature_type]}%\n")
    
    print("Overall Results:")
    print(f"Overall Average Error: {overall_average_error}")
    print(f"Overall Accuracy: {overall_accuracy}%")
