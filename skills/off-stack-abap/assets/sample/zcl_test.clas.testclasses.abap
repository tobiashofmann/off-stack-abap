CLASS ltcl_add DEFINITION FINAL FOR TESTING
  DURATION SHORT
  RISK LEVEL HARMLESS.

  PRIVATE SECTION.
    METHODS:
      positive_numbers FOR TESTING,
      negative_numbers FOR TESTING.
ENDCLASS.


CLASS ltcl_add IMPLEMENTATION.

  METHOD positive_numbers.
    cl_abap_unit_assert=>assert_equals(
      act = zcl_test=>add( num1 = 5 num2 = 10 )
      exp = 15
      msg = 'Adding two positive numbers failed' ).
  ENDMETHOD.

  METHOD negative_numbers.
    cl_abap_unit_assert=>assert_equals(
      act = zcl_test=>add( num1 = -3 num2 = -7 )
      exp = -10
      msg = 'Adding two negative numbers failed' ).
  ENDMETHOD.

ENDCLASS.
