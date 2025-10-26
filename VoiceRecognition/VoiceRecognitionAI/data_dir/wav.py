import os

def prepare_wav_scp(data_dir, output_file):
    with open(output_file, 'w') as f:
        for root, dirs, files in os.walk(data_dir):
            for file in files:
                if file.endswith('.wav'):
                    # Extract label (speaker ID) from the directory name
                    label = os.path.basename(os.path.dirname(root))
                    
                    # Construct the path relative to the script's directory
                    relative_path = os.path.relpath(os.path.join(root, file), start=os.getcwd())
                    
                    # Write to wav.scp file in the specified format
                    f.write(f'{label} {relative_path}\n')

    print(f'Wav.scp file generated: {output_file}')

# Specify your dataset directory containing audio recordings
data_directory = 'VoxCeleb1_test_wav/wav'

# Specify the output path for the wav.scp file
output_file_path = 'wav.scp'

# Generate the wav.scp file
prepare_wav_scp(data_directory, output_file_path)