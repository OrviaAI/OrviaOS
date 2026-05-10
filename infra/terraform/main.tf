terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

# Placeholder module boundaries — wire RDS, S3 Object Lock audit bucket, Athena Glue catalog per Engineering Guide v3 §M.5
