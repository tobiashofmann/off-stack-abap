"! <p class="shorttext synchronized" lang="en">Sample calculator for off-stack ABAP</p>
"! Demonstrates linting, transpiling, ABAP Unit, code coverage and ABAP Doc.
CLASS zcl_test DEFINITION
  PUBLIC
  FINAL
  CREATE PUBLIC.

  PUBLIC SECTION.
    "! <p class="shorttext synchronized" lang="en">Adds two numbers</p>
    "! @parameter num1 | First number
    "! @parameter num2 | Second number
    "! @parameter sum  | Sum of NUM1 and NUM2
    CLASS-METHODS add
      IMPORTING
        num1       TYPE i
        num2       TYPE i
      RETURNING
        VALUE(sum) TYPE i.

  PROTECTED SECTION.
  PRIVATE SECTION.
    "! Not covered by a unit test on purpose: shows up as uncovered in the coverage report.
    METHODS untested.
ENDCLASS.


CLASS zcl_test IMPLEMENTATION.

  METHOD add.
    sum = num1 + num2.
  ENDMETHOD.

  METHOD untested.
    DATA(text) = |Hello from off-stack ABAP|.
    text = to_upper( text ).
  ENDMETHOD.

ENDCLASS.
